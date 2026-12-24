import { useEffect, useState } from 'react';

import type { Marker, Workbench } from '@flamapy/ide-plugin-api';

/** The problems that the plugins report about the document, of every source. */
export function useProblems(problems: Workbench['problems']): readonly Marker[] {
  const [markers, setMarkers] = useState<readonly Marker[]>([]);
  useEffect(() => {
    const update = () => setMarkers([...problems.get().values()].flat());
    update();
    return problems.subscribe(update);
  }, [problems]);
  return markers;
}
