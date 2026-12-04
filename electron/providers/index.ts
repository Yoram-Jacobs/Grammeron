import { createProviderDispatcher } from './dispatcher';
import { ensureOllamaRunning } from './ollamaManager';

export { isProviderExternal } from './dispatcher';

const desktopDispatcher = createProviderDispatcher({
  ensureLoopbackOllama: ensureOllamaRunning,
});

export const dispatchCheckText = desktopDispatcher.dispatchCheckText;
export const dispatchTranslateText = desktopDispatcher.dispatchTranslateText;
export const dispatchListCheckLanguages = desktopDispatcher.dispatchListCheckLanguages;
export const dispatchTestConnection = desktopDispatcher.dispatchTestConnection;
