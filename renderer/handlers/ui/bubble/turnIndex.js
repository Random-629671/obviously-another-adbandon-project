import { appContext } from '../../../appContext.js';

export function resolveTurnIndex(index, sender, targetChatContainer) {
    if (typeof index === 'number' && !isNaN(index)) {
        return index;
    }
    if (index !== null && index !== undefined && !isNaN(parseInt(index, 10))) {
        return parseInt(index, 10);
    }
    return appContext.getNextTurnIndex();
}