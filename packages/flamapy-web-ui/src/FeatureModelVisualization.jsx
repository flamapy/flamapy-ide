/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState, useRef } from "react";
import Tree from "react-d3-tree";
import {
  attributeLines, attributeNames, boxHeight, boxWidth, DEFAULT_OPTIONS, HEADER_HEIGHT, LINE_HEIGHT, tallestBox,
} from "./graphOptions";

// The arc between the children, centred on the side of the box they hang from
const GroupArc = ({ horizontal, x, y, isAlternative, isCardinalityGroup, cardMin, cardMax }) => {
  const radius = 32.5;
  return (
    <g transform={`translate(${x},${y})`}>
      <path
        d={`M ${radius},0 A ${radius},${radius} 0 0,1 ${-radius},0`}
        transform={horizontal ? "rotate(-90)" : undefined}
        fill={isAlternative ? "none" : "gray"}
        stroke="black"
        strokeWidth="1"
        className="group"
      />
      {isCardinalityGroup && (
        <text
          x={horizontal ? 15 : 0}
          y={horizontal ? 0 : 15}
          fill="white"
          stroke="none"
          fontSize="12"
          textAnchor="middle"
          dominantBaseline="middle"
        >
          [{cardMin}..{cardMax}]
        </text>
      )}
    </g>
  );
};

// Helper function to calculate the width of a text string
const calculateTextWidth = (text, fontSize) => {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  context.font = `${fontSize}px sans-serif`;
  return context.measureText(text).width;
};

// The top of the box. Boxes grow down, so that a level of the tree stays aligned; from left
// to right it is aligned anyway, and the links look better at the middle of the box.
const boxTop = (height, horizontal) => (horizontal ? -height / 2 : -HEADER_HEIGHT / 2);

const RenderRectSvgNode = ({ nodeDatum, toggleNode, options, color }) => {
  const horizontal = options.orientation === "horizontal";
  const rectWidth = boxWidth(options);
  const rectHeight = boxHeight(nodeDatum, options);
  const top = boxTop(rectHeight, horizontal);
  const lines = attributeLines(nodeDatum, options);
  const padding = 10;
  const availableWidth = rectWidth - 2 * padding;

  const isMandatory = nodeDatum.attributes?.isMandatory;
  const isOptional = nodeDatum.attributes?.isOptional;
  const isAlternativeGroup = nodeDatum.attributes?.isAlternativeGroup;
  const isOrGroup = nodeDatum.attributes?.isOrGroup;
  const isCardinalityGroup = nodeDatum.attributes?.isCardinalityGroup;
  const cardinalityGroupMin = nodeDatum.attributes?.cardinalityGroup?.min;
  const cardinalityGroupMax = nodeDatum.attributes?.cardinalityGroup?.max == -1 ? "*" : nodeDatum.attributes?.cardinalityGroup?.max;
  const isAbstract = nodeDatum.attributes?.isAbstract;
  const isMultifeature = nodeDatum.attributes?.isMultifeature;
  const featureCardinalityMin = nodeDatum.attributes?.featureCardinality?.min;
  const featureCardinalityMax = nodeDatum.attributes?.featureCardinality?.max == -1 ? "*" : nodeDatum.attributes?.featureCardinality?.max;
  const featureCardinality = isMultifeature ? " [" + featureCardinalityMin + ".." + featureCardinalityMax + "]" : "";
  const isNumerical = nodeDatum.attributes?.isNumerical;
  const isString = nodeDatum.attributes?.isString;
  const featureType = options.types && (isNumerical || isString) ? " : " + nodeDatum.attributes?.featureType : "";

  const nodeName = nodeDatum.name + featureCardinality + featureType;
  const defaultFontSize = 20;

  const [fontSize, setFontSize] = useState(defaultFontSize);

  useEffect(() => {
    const textWidth = calculateTextWidth(nodeName, defaultFontSize);

    if (textWidth > availableWidth) {
      const newFontSize = (availableWidth / textWidth) * defaultFontSize;
      setFontSize(newFontSize);
    } else {
      setFontSize(defaultFontSize);
    }
  }, [nodeName, availableWidth]);

  const dotPosition = horizontal ? { x: -rectWidth / 2, y: 0 } : { x: 0, y: top };
  const hidden = nodeDatum.__rd3t?.collapsed ? nodeDatum.children?.length ?? 0 : 0;

  return (
    <g>
      {/* Rectangle to represent the node */}
      <rect
        width={rectWidth}
        height={rectHeight}
        x={-rectWidth / 2}
        y={top}
        fill={isAbstract ? "lightgray" : "lightblue"}
        stroke={color ?? "blue"}
        strokeWidth={color ? 5 : 1}
        rx="10"
        onClick={toggleNode}
      />

      {/* Node name inside the rectangle */}
      <text
        fill="black"
        stroke="none"
        x="0"
        y={top + HEADER_HEIGHT / 2 + 5}
        textAnchor="middle"
        style={{ fontSize: `${fontSize}px`, fontWeight: "lighter", fontStyle: isAbstract ? "italic" : "normal" }}
      >
        {nodeName}
      </text>

      {lines.length > 0 && (
        <line
          x1={-rectWidth / 2}
          x2={rectWidth / 2}
          y1={top + HEADER_HEIGHT - 6}
          y2={top + HEADER_HEIGHT - 6}
          stroke="blue"
          strokeWidth="0.5"
        />
      )}
      {lines.map(({ text, full }, index) => (
        <text
          key={index}
          x={-rectWidth / 2 + padding}
          y={top + HEADER_HEIGHT + 8 + index * LINE_HEIGHT}
          fill="black"
          stroke="none"
          fontSize="11"
          fontFamily="monospace"
        >
          <title>{full}</title>
          {text}
        </text>
      ))}

      {/* Render a black dot if the feature is mandatory */}
      {isMandatory && (
        <circle cx={dotPosition.x} cy={dotPosition.y} r={5} fill="black" />
      )}

      {/* Render a white dot if the feature is optional */}
      {isOptional && (
        <circle
          cx={dotPosition.x}
          cy={dotPosition.y}
          r={5}
          fill="white"
          stroke="black"
        />
      )}

      {hidden > 0 ? (
        <text
          x={horizontal ? rectWidth / 2 + 6 : 0}
          y={horizontal ? 4 : top + rectHeight + 16}
          textAnchor={horizontal ? "start" : "middle"}
          fill="gray"
          stroke="none"
          fontSize="13"
        >
          <title>Click the box to show its children</title>
          {`+${hidden}`}
        </text>
      ) : (
        (isAlternativeGroup || isOrGroup || isCardinalityGroup) && (
          <GroupArc
            horizontal={horizontal}
            x={horizontal ? rectWidth / 2 : 0}
            y={horizontal ? 0 : top + rectHeight}
            isAlternative={isAlternativeGroup}
            isCardinalityGroup={isCardinalityGroup}
            cardMin={cardinalityGroupMin}
            cardMax={cardinalityGroupMax}
          />
        )
      )}
    </g>
  );
};

const LEVELS = [
  { value: 0, label: "All" },
  ...[1, 2, 3, 4, 5].map((level) => ({ value: level, label: String(level) })),
];

const Check = ({ label, checked, onChange }) => (
  <label className="flex items-center gap-2 cursor-pointer min-w-0">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span className="truncate" title={label}>{label}</span>
  </label>
);

const OptionsPanel = ({ options, change, names }) => (
  <div className="w-56 p-3 mb-2 space-y-3 rounded-md text-[13px] bg-white text-gray-800 border border-black/10 shadow-md">
    <div className="space-y-1">
      <Check label="Attributes" checked={options.attributes} onChange={(attributes) => change({ attributes })} />
      {options.attributes && (
        <div className="pl-5 space-y-1 max-h-40 overflow-y-auto">
          {names.length === 0 && <span className="text-gray-500">The model has no attributes.</span>}
          {names.map((name) => (
            <Check
              key={name}
              label={name}
              checked={!options.hiddenAttributes.includes(name)}
              onChange={(show) =>
                change({
                  hiddenAttributes: show
                    ? options.hiddenAttributes.filter((other) => other !== name)
                    : [...options.hiddenAttributes, name],
                })}
            />
          ))}
        </div>
      )}
    </div>
    <Check label="Feature types" checked={options.types} onChange={(types) => change({ types })} />
    <label className="flex items-center justify-between gap-2">
      Direction
      <select
        className="border border-black/20 rounded px-1 py-0.5 bg-white"
        value={options.orientation}
        onChange={(event) => change({ orientation: event.target.value })}
      >
        <option value="vertical">Top to bottom</option>
        <option value="horizontal">Left to right</option>
      </select>
    </label>
    <label className="flex items-center justify-between gap-2">
      Levels open
      <select
        className="border border-black/20 rounded px-1 py-0.5 bg-white"
        value={options.levels}
        onChange={(event) => change({ levels: Number(event.target.value) })}
      >
        {LEVELS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
  </div>
);

/**
 * Component that renders the tree and centers it. `settings` (optional, `ctx.settings` of a
 * plugin) remembers the display options. `highlights` (optional): a Map with the colour of the
 * features to point out, by name.
 */
export default function FeatureModelVisualization({ treeData, constraints, saveFile, settings, highlights }) {
  const [options, setOptions] = useState(() => ({ ...DEFAULT_OPTIONS, ...settings?.get("options", {}) }));
  const [showOptions, setShowOptions] = useState(false);
  const change = (changes) => {
    const next = { ...options, ...changes };
    setOptions(next);
    settings?.set("options", next);
  };
  const horizontal = options.orientation === "horizontal";
  const names = useMemo(() => attributeNames(treeData), [treeData]);
  const nodeSize = useMemo(() => {
    const height = tallestBox(treeData, options);
    return horizontal
      ? { x: boxWidth(options) + 90, y: height + 20 }
      : { x: boxWidth(options) + 10, y: height + 80 };
  }, [treeData, options, horizontal]);

  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const containerRef = useRef(null); // Reference to the parent container
  const svgRef = useRef(null); // Reference to the SVG container for exporting
  const [showConstraints, setShowConstraints] = useState(false);

  // Run on initial render, window resize and change of direction to update the tree position
  useEffect(() => {
    const updateTreePosition = () => {
      if (containerRef.current) {
        const { width, height } = containerRef.current.getBoundingClientRect();
        setTranslate(horizontal ? { x: width / 4, y: height / 2 } : { x: width / 2, y: height / 4 });
      }
    };
    updateTreePosition();
    window.addEventListener("resize", updateTreePosition);
    return () => window.removeEventListener("resize", updateTreePosition);
  }, [horizontal]);

  const exportSVG = () => {
    const svgElement = svgRef.current.querySelector("svg");
    if (!svgElement) return;

    const paths = svgElement.querySelectorAll("path:not(.group)");
    paths.forEach((path) => {
      path.setAttribute("stroke", "black");
      path.setAttribute("stroke-width", "1");
      path.setAttribute("fill", "none");
    });

    svgElement.setAttribute("xmlns", "http://www.w3.org/2000/svg");

    const svgData = new XMLSerializer().serializeToString(svgElement);
    const svgBlob = new Blob([svgData], {
      type: "image/svg+xml;charset=utf-8",
    });
    saveFile("tree-visualization.svg", svgBlob);
  };

  // From left to right, react-d3-tree has the horizontal position in `y`.
  const straightPathFunc = ({ source, target }) => {
    if (horizontal) {
      const half = boxWidth(options) / 2;
      return `M${source.y + half},${source.x}L${target.y - half},${target.x}`;
    }
    const height = boxHeight(source.data, options);
    return `M${source.x},${source.y + boxTop(height, false) + height}L${target.x},${target.y + boxTop(0, false)}`;
  };

  return (
    <div ref={containerRef} className="w-full h-full relative mb-2 mt-2 dark:bg-gray-200">
      <div className="absolute top-4 left-4 flex flex-col items-start z-10">
        <button
          onClick={exportSVG}
          className=" bg-blue-500 text-white px-4 py-2 rounded-md mb-2"
        >
          Export as SVG
        </button>
        <button
          className="bg-blue-500 text-white px-4 py-2 rounded-md mb-2"
          aria-expanded={showOptions}
          onClick={() => setShowOptions(!showOptions)}
        >
          Display options
        </button>
        {showOptions && <OptionsPanel options={options} change={change} names={names} />}
        {constraints && constraints.length > 0 && (
          <button
            className="bg-blue-500 text-white px-4 py-2  rounded-md"
            onClick={() => setShowConstraints(!showConstraints)}
          >
            {showConstraints ? "Hide" : "Show"} Constraints
          </button>
        )}
      </div>
      {/* Tree component from react-d3-tree */}
      <div ref={svgRef} className="w-full h-full">
        <Tree
          key={options.levels}
          data={treeData}
          nodeSize={nodeSize}
          initialDepth={options.levels || undefined}
          translate={translate}
          renderCustomNodeElement={(rd3tProps) => (
            <RenderRectSvgNode
              nodeDatum={rd3tProps.nodeDatum}
              toggleNode={rd3tProps.toggleNode}
              options={options}
              color={highlights?.get(rd3tProps.nodeDatum.name)}
            />
          )}
          orientation={options.orientation}
          pathFunc={straightPathFunc}
        />
        {showConstraints && constraints && constraints.length > 0 && (
          <div className="absolute top-4 right-4 p-4 rounded-lg bg-neutral-300 h-min">
            <div className="font-bold text-xl px-4 py-2">Constraints</div>
            {constraints.map((constraint, index) => (
              <div key={index} className="text-s font-mono">
                {constraint}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
