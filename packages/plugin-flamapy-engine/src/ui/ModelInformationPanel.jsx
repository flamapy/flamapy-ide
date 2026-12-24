/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
// Direct file imports: the web-ui barrel pulls monaco (untestable in node).
import { vsBtnPrimary } from "@flamapy/web-ui/src/ui/styles.js";
import ModelProperties from "./ModelProperties.jsx";

// The "Model information" side panel: validates the model and computes its metrics on
// demand. Validation problems live in the bottom PROBLEMS tab; metrics are not computed
// on every keystroke because some of them are full analyses.
function ModelInformationPanel({ analysis, worker, onError }) {
  const [validation, setValidation] = useState(analysis.validation);
  const [metrics, setMetrics] = useState(null); // [{ name, value?, status }], in order
  const [validating, setValidating] = useState(false); // seconds, for a large model
  const runRef = useRef(null); // the AbortController of the running computation

  // Metrics describe the model they were computed for: drop them when it changes.
  useEffect(() => {
    const subscription = analysis.onValidationChange(() => {
      runRef.current?.abort();
      setValidation(analysis.validation);
      setMetrics(null);
    });
    return () => {
      subscription.dispose();
      runRef.current?.abort();
    };
  }, [analysis]);

  // One call per metric: each shows when it is ready, and whatever else the user runs
  // waits for the current one only.
  async function validateAndCompute() {
    runRef.current?.abort();
    setMetrics(null);
    setValidating(true);
    const result = await analysis.validateNow();
    setValidating(false);
    setValidation(result);
    if (!result?.valid) return;
    const run = new AbortController();
    runRef.current = run;
    const { signal } = run;
    const update = (name, change) =>
      setMetrics((current) => current?.map((metric) => (metric.name === name ? { ...metric, ...change } : metric)));
    try {
      const names = await worker.call("getMetricNames", undefined, { signal });
      if (signal.aborted) return;
      setMetrics(names.map((name) => ({ name, status: "pending" })));
      for (const name of names) {
        update(name, { status: "running" });
        try {
          const value = await worker.call("getMetric", name, { signal });
          if (signal.aborted) return;
          update(name, { status: "done", value });
        } catch (error) {
          if (signal.aborted) return;
          // Stopped by the user, or the engine restarted: the rest would not run either.
          if (error.name === "EngineRestartError" || error.message.includes("KeyboardInterrupt")) {
            setMetrics((current) =>
              current?.map((metric) => (metric.status === "done" ? metric : { ...metric, status: "stopped" })));
            throw error;
          }
          update(name, { status: "done", value: analysis.describeError(error) });
        }
      }
    } catch (error) {
      if (!signal.aborted) onError(error);
    }
  }

  return (
    <div className="space-y-2">
      <button
        className={`${vsBtnPrimary} w-full justify-center disabled:opacity-60`}
        disabled={validating}
        onClick={validateAndCompute}
      >
        {validating ? "Validating…" : "Validate & compute metrics"}
      </button>
      {validation?.valid && metrics ? (
        <ModelProperties metrics={metrics} />
      ) : (
        <p className="text-[12px] text-gray-500 dark:text-gray-400">
          {validation && !validation.valid
            ? "The model has problems — see the Problems tab."
            : "Use the button above to compute the model metrics."}
        </p>
      )}
    </div>
  );
}

export default ModelInformationPanel;
