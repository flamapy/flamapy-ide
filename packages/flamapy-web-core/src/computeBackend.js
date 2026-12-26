// Compute backend selection: run analysis operations either in-browser (WASM /
// Pyodide, the default) or against a remote flamapy-rest API. Only the facade
// analysis operations are offloaded to REST; everything else (editing,
// validation, tree, import/export, charts, configurator) always runs in WASM,
// so this is a hybrid — WASM is still loaded when REST is selected.

export const WASM = "wasm";
export const REST = "rest";

export const DEFAULT_REST_URL = "https://rest.flamapy.org";

// flamapy-rest mounts every operation under this blueprint prefix; the
// configurable URL is the server root and we append the API path + method.
const API_PREFIX = "/api/v1/operations";

// flamapy-rest derives the multipart field name from the facade parameter name:
// a `*_path` parameter is sent as an uploaded file under its stripped name
// (configuration_path -> configuration), and a couple of legacy renames apply.
const LEGACY_FIELD = { feature_name: "feature" };

function fieldName(param) {
  if (param.endsWith("_path")) return param.slice(0, -"_path".length);
  return LEGACY_FIELD[param] ?? param;
}

// --- result formatting -----------------------------------------------------
// The REST API returns the raw facade result; the WASM bridge instead returns
// the output of flamapy_ide.py's _serialize_facade_result. We port that logic
// here so the Output panel renders REST results identically.

function pyStr(value) {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  return String(value);
}

function displayItem(item) {
  if (Array.isArray(item)) return item.map(pyStr).join(", ");
  if (item && typeof item === "object") {
    // Configuration objects (returned by configurations/sampling/filter)
    // serialize as {elements: {feature: value}, is_full}; render them like
    // Configuration.__str__ does in flamapy — the selected feature names.
    if (item.elements && typeof item.elements === "object") {
      return Object.entries(item.elements)
        .filter(([, value]) => value)
        .map(([feature]) => feature)
        .join(", ");
    }
    return Object.entries(item)
      .map(([k, v]) => `${k}: ${pyStr(v)}`)
      .join(", ");
  }
  return pyStr(item);
}

export function formatFacadeResult(raw) {
  if (raw === null || raw === undefined) {
    return (
      "The operation could not be computed. The required plugin may be " +
      "unavailable or the operation may not be supported for this model."
    );
  }
  if (
    typeof raw === "boolean" ||
    typeof raw === "number" ||
    typeof raw === "string"
  ) {
    return raw;
  }
  if (Array.isArray(raw)) return raw.map(displayItem);
  if (typeof raw === "object") {
    return Object.entries(raw).map(([k, v]) => `${k}: ${displayItem(v)}`);
  }
  return String(raw);
}

// --- REST transport --------------------------------------------------------

// The solver names of the IDE for the model extensions that are called otherwise.
const SOLVER_OF_EXTENSION = { pysat: "sat", pysat_diagnosis: "sat" };

// flamapy-rest sends where a result comes from in headers (a 2.x server sends none):
// a ResultProvenance, see @flamapy/ide-plugin-api.
function provenanceFrom(headers) {
  const exact = headers?.get("X-Flamapy-Exact");
  if (!exact) return undefined;
  const backend = headers.get("X-Flamapy-Backend");
  const caveats = headers.get("X-Flamapy-Caveats");
  return {
    exact: exact === "true",
    ...(backend && backend !== "fm" ? { solver: SOLVER_OF_EXTENSION[backend] ?? backend } : {}),
    ...(caveats ? { caveats: JSON.parse(caveats) } : {}),
  };
}

// A string, or a number whole (so the digits inside a string are left alone).
const STRING_OR_NUMBER = /"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;

// JSON.parse, with the integers that a JavaScript number cannot hold as strings of digits:
// counts of configurations often are, and would be rounded or become Infinity.
function parseKeepingDigits(json) {
  return JSON.parse(
    json.replace(STRING_OR_NUMBER, (token) =>
      /^-?\d+$/.test(token) && !Number.isSafeInteger(Number(token)) ? `"${token}"` : token
    )
  );
}

// Returns { value, provenance }.
async function postOperation(baseUrl, method, modelText, fields, files) {
  const form = new FormData();
  form.append("model", new Blob([modelText], { type: "text/plain" }), "model.uvl");
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && value !== "") {
      form.append(key, String(value));
    }
  }
  for (const [key, file] of Object.entries(files || {})) {
    form.append(
      key,
      new Blob([file.content], { type: "text/plain" }),
      file.filename
    );
  }

  const url = `${baseUrl.replace(/\/+$/, "")}${API_PREFIX}/${method}`;
  let response;
  try {
    response = await fetch(url, { method: "POST", body: form });
  } catch (err) {
    throw new Error(
      `Could not reach the REST API at ${baseUrl} (${err.message}). ` +
        "Check the URL, your connection, and that the server allows this origin (CORS)."
    );
  }

  const body = await response.text();
  // A null facade result is surfaced by flamapy-rest as 404 {"error": ...};
  // treat it the same as the WASM "could not be computed" path.
  if (response.status === 404) return { value: null };
  if (!response.ok) {
    let message = body;
    try {
      const parsed = JSON.parse(body);
      message = parsed.error || parsed.message || body;
    } catch {
      /* keep raw body */
    }
    throw new Error(`REST API error ${response.status}: ${message}`);
  }
  return { value: parseKeepingDigits(body), provenance: provenanceFrom(response.headers) };
}

// Run a plain analysis operation (scalar args only) against the REST API.
export async function executeRestOperation(request) {
  return (await executeRestOperationWithProvenance(request)).display;
}

// The same, as { display, provenance }.
export async function executeRestOperationWithProvenance({ baseUrl, method, modelText, args = {} }) {
  const fields = {};
  for (const [key, value] of Object.entries(args)) fields[fieldName(key)] = value;
  const { value, provenance } = await postOperation(baseUrl, method, modelText, fields, {});
  return { display: formatFacadeResult(value), provenance };
}

// Run a configuration-driven operation; the {feature: value} selection is sent
// as a .csvconf upload (feature,value per row — booleans parsed server-side).
export async function executeRestOperationWithConfig({
  baseUrl,
  method,
  modelText,
  configMapping,
  args = {},
}) {
  const fields = {};
  for (const [key, value] of Object.entries(args)) fields[fieldName(key)] = value;
  const csv = Object.entries(configMapping || {})
    .map(([feature, value]) => `${feature},${value}`)
    .join("\n");
  const files = { configuration: { content: csv, filename: "configuration.csvconf" } };
  const { value } = await postOperation(baseUrl, method, modelText, fields, files);
  return formatFacadeResult(value);
}
