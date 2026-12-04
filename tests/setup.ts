import '@testing-library/jest-dom/vitest';

if (typeof navigator !== 'undefined' && !navigator.clipboard) {
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async () => undefined,
    },
    configurable: true,
  });
}
