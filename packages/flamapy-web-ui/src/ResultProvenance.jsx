/* eslint-disable react/prop-types */

// Under a result: the solver that computed it and, when it is not exact, a warning that
// says why. `provenance` is a ResultProvenance (see @flamapy/ide-plugin-api).
const ResultProvenance = ({ provenance }) => {
  if (!provenance || (provenance.exact && !provenance.solver)) return null;
  const { exact, solver, caveats = [] } = provenance;
  return (
    <div className="mt-2 text-[11.5px] font-sans">
      {!exact && (
        <p role="note" className="text-amber-700 dark:text-amber-400">
          <span className="font-semibold">Not exact</span>
          {caveats.length > 0 && `: ${caveats.join("; ")}`}
        </p>
      )}
      {solver && <p className="text-gray-500 dark:text-gray-400">Solver: {solver.toUpperCase()}</p>}
    </div>
  );
};

export default ResultProvenance;
