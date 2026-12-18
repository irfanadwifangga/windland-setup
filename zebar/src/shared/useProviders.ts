import { useEffect, useState } from 'react';
import type { ProviderGroup, ProviderGroupConfig } from 'zebar';

/**
 * Subscribes a component to a Zebar provider group and re-renders on every output.
 */
export function useProviders<T extends ProviderGroupConfig>(group: ProviderGroup<T>) {
  const [output, setOutput] = useState(() => ({ ...group.outputMap }));

  useEffect(() => {
    group.onOutput(outputMap => setOutput({ ...outputMap }));
  }, [group]);

  return output;
}
