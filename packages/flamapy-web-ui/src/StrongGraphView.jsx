/* eslint-disable react/prop-types */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import Segmented from "./ui/Segmented.jsx";
import {
  GRAPHS,
  GRAPH_HELP,
  GRAPH_LABELS,
  adjacent,
  buildGraph,
  defaultMode,
  featuresWithStatus,
  graphCounts,
  matching,
  neighborhood,
  variableFeatures,
} from "./strongGraph.js";

// The graphs of strong dependencies and conflicts of the model: requires (arrows), excludes (red
// lines) and at-least-one (green dashed lines), among the variable features. The reduced form shows
// the skeleton and the primitive links; the complete one, every implied link.

const WIDTH = 1000; // the drawing's own units: the svg scales to its box
const HEIGHT = 650;
const RADIUS = 7;

const LINK_STYLE = {
  requires: { color: "#2563eb", width: 1.4, dash: null, distance: 70, strength: 0.5 },
  excludes: { color: "#dc2626", width: 1.8, dash: null, distance: 120, strength: 0.15 },
  atleastone: { color: "#059669", width: 1.6, dash: "5 4", distance: 120, strength: 0.15 },
  atomic: { color: "#9ca3af", width: 1.4, dash: "1 3", distance: 26, strength: 0.9 },
};
const SET_COLORS = d3.schemeTableau10;
const NEUTRAL = "#9ca3af";
const DIMMED = 0.12;

function setColor(atomicSet) {
  return atomicSet === null || atomicSet === undefined ? NEUTRAL : SET_COLORS[atomicSet % SET_COLORS.length];
}

function Swatch({ type }) {
  const style = LINK_STYLE[type];
  return (
    <svg width="34" height="10" aria-hidden="true" className="shrink-0">
      <line
        x1="1" y1="5" x2={type === "requires" ? 27 : 33} y2="5"
        stroke={style.color} strokeWidth={style.width + 0.4} strokeDasharray={style.dash ?? undefined}
      />
      {type === "requires" && <path d="M33 5 L26 1.5 L26 8.5 Z" fill={style.color} />}
    </svg>
  );
}

function Chips({ names, onSelect, empty = "None" }) {
  if (!names || names.length === 0) return <span className="text-gray-400">{empty}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {names.map((name) => (
        <button
          key={name}
          type="button"
          onClick={() => onSelect(name)}
          className="px-1.5 py-0.5 rounded bg-black/[.06] dark:bg-white/10 hover:bg-accent hover:text-white text-[12px]"
        >
          {name}
        </button>
      ))}
    </span>
  );
}

function Detail({ title, children }) {
  return (
    <div className="mb-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">
        {title}
      </div>
      {children}
    </div>
  );
}

function SelectedFeature({ data, name, onSelect }) {
  const near = useMemo(() => neighborhood(data, name), [data, name]);
  return (
    <div className="mb-4 rounded-md border border-black/10 dark:border-white/10 p-2">
      <div className="font-semibold break-words">
        {name}
        {near.abstract && <span className="ml-1 font-normal text-gray-500">(abstract)</span>}
      </div>
      <div className="text-[12px] text-gray-500 dark:text-gray-400 mb-2">{near.status} feature</div>
      <Detail title="Requires"><Chips names={near.requires} onSelect={onSelect} /></Detail>
      <Detail title="Required by"><Chips names={near.requiredBy} onSelect={onSelect} /></Detail>
      <Detail title="Excludes"><Chips names={near.excludes} onSelect={onSelect} /></Detail>
      {near.atleastone && (
        <Detail title="At least one with"><Chips names={near.atleastone} onSelect={onSelect} /></Detail>
      )}
      {near.atomicSet.length > 0 && (
        <Detail title="Always together with"><Chips names={near.atomicSet} onSelect={onSelect} /></Detail>
      )}
    </div>
  );
}

function Message({ children }) {
  return (
    <div className="flex-1 flex items-center justify-center p-6 text-sm text-gray-500 dark:text-gray-400 text-center">
      {children}
    </div>
  );
}

const StrongGraphView = ({ data }) => {
  const [mode, setMode] = useState(() => defaultMode(data));
  const [shown, setShown] = useState({ requires: true, excludes: true, atleastone: true });
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");

  const svgRef = useRef(null);
  const selectedRef = useRef(selected);
  const queryRef = useRef(query);
  const hoverRef = useRef(null);
  const applyRef = useRef(null);
  const fitRef = useRef(null);
  selectedRef.current = selected;
  queryRef.current = query;

  // A new model: start over.
  useEffect(() => {
    setMode(defaultMode(data));
    setSelected(null);
  }, [data]);

  const graph = useMemo(() => (data?.features ? buildGraph(data, { mode, shown }) : null), [data, mode, shown]);
  const counts = useMemo(() => (data?.features ? graphCounts(data) : null), [data]);
  const hasAtLeastOne = Boolean(data?.complete?.atleastone);

  const select = useCallback((name) => setSelected((current) => (current === name ? null : name)), []);

  useEffect(() => {
    const svgElement = svgRef.current;
    if (!graph || !svgElement) return undefined;

    const svg = d3.select(svgElement);
    svg.selectAll("*").remove();
    const nodes = graph.nodes.map((n) => ({ ...n }));
    const links = graph.links.map((l) => ({ ...l }));
    const count = nodes.length;

    const defs = svg.append("defs");
    for (const [id, orient] of [["sg-end", "auto"], ["sg-start", "auto-start-reverse"]]) {
      defs.append("marker")
        .attr("id", id).attr("viewBox", "0 0 10 10").attr("refX", 9).attr("refY", 5)
        .attr("markerWidth", 7).attr("markerHeight", 7).attr("orient", orient)
        .append("path").attr("d", "M0 0 L10 5 L0 10 Z").attr("fill", LINK_STYLE.requires.color);
    }

    const viewport = svg.append("g");
    const linkSelection = viewport.append("g").selectAll("line").data(links).join("line")
      .attr("stroke", (l) => LINK_STYLE[l.type].color)
      .attr("stroke-width", (l) => LINK_STYLE[l.type].width)
      .attr("stroke-dasharray", (l) => LINK_STYLE[l.type].dash)
      .attr("marker-end", (l) => (l.type === "requires" ? "url(#sg-end)" : null))
      .attr("marker-start", (l) => (l.type === "requires" && l.bidirectional ? "url(#sg-start)" : null));

    const nodeSelection = viewport.append("g").selectAll("g").data(nodes).join("g")
      .attr("class", "sg-node").style("cursor", "pointer");
    nodeSelection.append("circle")
      .attr("r", RADIUS)
      .attr("fill", (n) => setColor(n.atomicSet))
      .attr("stroke", "#374151").attr("stroke-width", 1.2)
      .attr("stroke-dasharray", (n) => (n.abstract ? "3 2" : null));
    nodeSelection.append("text")
      .attr("x", RADIUS + 3).attr("y", 4)
      .style("font-size", "11px").style("pointer-events", "none")
      .style("paint-order", "stroke").style("stroke", "var(--sg-halo)").style("stroke-width", "3px")
      .attr("fill", "currentColor")
      .text((n) => n.id);
    nodeSelection.append("title").text((n) => n.id);

    // Dim what is not near the hovered (or selected) feature, or does not match the search.
    function apply() {
      const focus = hoverRef.current ?? selectedRef.current;
      const inGraph = focus && nodes.some((n) => n.id === focus); // core and dead features are not drawn
      const near = inGraph ? adjacent(links, focus) : null;
      const found = matching(nodes, queryRef.current);
      const lit = (id) => (near ? near.has(id) : true) && (found ? found.has(id) || id === focus : true);
      nodeSelection.style("opacity", (n) => (lit(n.id) ? 1 : DIMMED));
      nodeSelection.select("circle")
        .attr("stroke", (n) => (n.id === selectedRef.current ? "#f59e0b" : "#374151"))
        .attr("stroke-width", (n) => (n.id === selectedRef.current ? 3 : found?.has(n.id) ? 2.4 : 1.2));
      linkSelection.style("opacity", (l) => {
        if (inGraph) return l.source.id === focus || l.target.id === focus ? 1 : DIMMED;
        return found && !(found.has(l.source.id) || found.has(l.target.id)) ? DIMMED : 0.85;
      });
    }
    applyRef.current = apply;

    nodeSelection
      .on("mouseenter", (_, n) => { hoverRef.current = n.id; apply(); })
      .on("mouseleave", () => { hoverRef.current = null; apply(); })
      .on("click", (event, n) => { event.stopPropagation(); select(n.id); });
    svg.on("click", () => setSelected(null));

    function position() {
      linkSelection.each(function place(l) {
        const dx = l.target.x - l.source.x;
        const dy = l.target.y - l.source.y;
        const length = Math.hypot(dx, dy) || 1;
        const gap = RADIUS + 2;
        d3.select(this)
          .attr("x1", l.source.x + (dx / length) * (l.bidirectional ? gap : 0))
          .attr("y1", l.source.y + (dy / length) * (l.bidirectional ? gap : 0))
          .attr("x2", l.target.x - (dx / length) * (l.type === "requires" ? gap : 0))
          .attr("y2", l.target.y - (dy / length) * (l.type === "requires" ? gap : 0));
      });
      nodeSelection.attr("transform", (n) => `translate(${n.x},${n.y})`);
    }

    const simulation = d3.forceSimulation(nodes)
      .force("link", d3.forceLink(links).id((n) => n.id)
        .distance((l) => LINK_STYLE[l.type].distance).strength((l) => LINK_STYLE[l.type].strength))
      .force("charge", d3.forceManyBody().strength(-Math.min(420, 90 + 2600 / Math.sqrt(count + 1))))
      .force("center", d3.forceCenter(WIDTH / 2, HEIGHT / 2))
      .force("x", d3.forceX(WIDTH / 2).strength(0.04))
      .force("y", d3.forceY(HEIGHT / 2).strength(0.06))
      .force("collide", d3.forceCollide(RADIUS + 6))
      .stop();
    simulation.tick(count > 250 ? 100 : 220); // settle before the first frame: no jumble to watch
    position();

    const zoom = d3.zoom().scaleExtent([0.15, 6]).on("zoom", (event) => {
      viewport.attr("transform", event.transform);
    });
    svg.call(zoom).on("dblclick.zoom", null);

    function fit() {
      if (nodes.length === 0) return;
      const xs = nodes.map((n) => n.x);
      const ys = nodes.map((n) => n.y);
      const [x0, x1] = [Math.min(...xs) - 40, Math.max(...xs) + 140]; // room for the labels
      const [y0, y1] = [Math.min(...ys) - 30, Math.max(...ys) + 30];
      const scale = Math.min(2, 0.95 / Math.max((x1 - x0) / WIDTH, (y1 - y0) / HEIGHT));
      const transform = d3.zoomIdentity
        .translate(WIDTH / 2 - (scale * (x0 + x1)) / 2, HEIGHT / 2 - (scale * (y0 + y1)) / 2)
        .scale(scale);
      svg.call(zoom.transform, transform);
    }
    fitRef.current = fit;
    fit();

    nodeSelection.call(
      d3.drag()
        .on("start", (event, n) => {
          if (!event.active) simulation.alphaTarget(0.25).restart();
          n.fx = n.x; n.fy = n.y;
        })
        .on("drag", (event, n) => { n.fx = event.x; n.fy = event.y; })
        .on("end", (event, n) => {
          if (!event.active) simulation.alphaTarget(0);
          n.fx = null; n.fy = null;
        })
    );
    simulation.on("tick", position);
    simulation.alpha(0.02).restart(); // the layout is already good: this only lets the nodes breathe

    apply();
    return () => {
      simulation.stop();
      svg.on(".zoom", null).on("click", null);
      applyRef.current = null;
      fitRef.current = null;
    };
  }, [graph, select]);

  useEffect(() => {
    applyRef.current?.();
  }, [selected, query]);

  if (!data) return <Message>Computing…</Message>;
  if (data.error) {
    return <Message>The strong graphs cannot be computed: {data.error}</Message>;
  }
  const variable = variableFeatures(data);
  if (variable.length === 0) {
    return (
      <Message>
        Every feature is core or dead: there are no choices, so the graphs are empty.
      </Message>
    );
  }

  const core = featuresWithStatus(data, "core");
  const dead = featuresWithStatus(data, "dead");
  const countOf = (g) => counts[mode][g];

  return (
    <div
      className="flex-1 min-h-0 flex w-full bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100
        [--sg-halo:#ffffff] dark:[--sg-halo:#111827]"
    >
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 border-b border-black/10 dark:border-white/10">
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { value: "reduced", label: "Reduced", title: "The skeleton and the primitive links: what can be read" },
              { value: "complete", label: "Complete", title: "Every implied link (can be dense)" },
            ]}
          />
          <div className="flex items-center gap-3">
            {GRAPHS.map((g) => {
              const disabled = g === "atleastone" && !hasAtLeastOne;
              return (
                <label
                  key={g}
                  title={disabled ? "Not computed for this model" : GRAPH_HELP[g]}
                  className={`flex items-center gap-1.5 text-[12px] ${disabled ? "opacity-40" : "cursor-pointer"}`}
                >
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={shown[g] && !disabled}
                    onChange={(e) => setShown((s) => ({ ...s, [g]: e.target.checked }))}
                  />
                  <Swatch type={g} />
                  {GRAPH_LABELS[g]}
                  {!disabled && <span className="text-gray-400">({countOf(g)})</span>}
                </label>
              );
            })}
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a feature"
            aria-label="Find a feature"
            className="ml-auto w-44 px-2 py-1 text-[12px] rounded border border-black/15 dark:border-white/15 bg-transparent"
          />
          <button
            type="button"
            onClick={() => fitRef.current?.()}
            className="px-2 py-1 text-[12px] rounded border border-black/15 dark:border-white/15 hover:bg-black/5 dark:hover:bg-white/10"
            title="Fit the graph to the view"
          >
            Fit
          </button>
        </div>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          className="flex-1 min-h-0 w-full"
          role="img"
          aria-label="Strong graphs of the model"
        />
      </div>

      <aside className="w-72 shrink-0 border-l border-black/10 dark:border-white/10 overflow-y-auto p-3 text-[13px]">
        {selected ? (
          <SelectedFeature data={data} name={selected} onSelect={setSelected} />
        ) : (
          <p className="mb-4 text-[12px] text-gray-500 dark:text-gray-400">
            Click a feature to see what it requires, what requires it and what it excludes. Drag to
            move it, scroll to zoom.
          </p>
        )}

        <Detail title="Model">
          <div>{counts.variable} variable features (the nodes)</div>
          <div>{counts.atomicSets} atomic sets</div>
          <div className="text-[12px] text-gray-500 dark:text-gray-400 mt-1">
            Engine: {data.engine === "pysat" ? "PySAT" : "Strong4VM"}
          </div>
        </Detail>

        <Detail title={`Atomic sets (${data.atomicSets.length})`}>
          {data.atomicSets.length === 0 ? (
            <span className="text-gray-400">None</span>
          ) : (
            data.atomicSets.map((members, i) => (
              <div key={members.join("|")} className="flex items-start gap-1.5 mb-1.5">
                <span
                  className="mt-1 inline-block w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ background: setColor(variable.find((f) => f.name === members[0])?.atomicSet ?? i) }}
                />
                <Chips names={members} onSelect={setSelected} />
              </div>
            ))
          )}
        </Detail>

        <Detail title={`Core features (${core.length})`}>
          <Chips names={core} onSelect={setSelected} />
        </Detail>
        <Detail title={`Dead features (${dead.length})`}>
          <Chips names={dead} onSelect={setSelected} />
        </Detail>
        <div className="text-[11px] text-gray-500 dark:text-gray-400">
          Core and dead features are in every product or in none, so they are not in the graphs. Dashed
          circles are abstract features.
        </div>
      </aside>
    </div>
  );
};

export default StrongGraphView;
