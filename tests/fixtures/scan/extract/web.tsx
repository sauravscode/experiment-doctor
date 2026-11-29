import React from 'react';
import { FlagsmithProvider, useExperiment } from '@flagsmith/flagsmith/react';

export function Pricing() {
  const annualFirst = useExperiment('pricing_cta');

  return (
    <FlagsmithProvider
      options={{
        environmentID: 'ser-web-env',
        enableEvents: true,
        api: 'http://localhost:8000/api/v1/',
      }}
    >
      <button>{annualFirst ? 'Annual first' : 'Monthly first'}</button>
    </FlagsmithProvider>
  );
}
