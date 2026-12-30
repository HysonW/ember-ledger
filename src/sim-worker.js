import { simulateBatch } from "./simulator.js";

self.onmessage = (event) => {
  const { id, modifiers, runs, seedStart } = event.data || {};
  try {
    const result = simulateBatch({ runs, seedStart, modifiers });
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error?.message || String(error) });
  }
};
