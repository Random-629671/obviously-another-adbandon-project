export async function syncCodingModeConfig(isActive, workspacePath = '') {
    try {
        const sysConfig = (await window.electronAPI.getConfigFile('config.json')) || {};
        if (sysConfig.coding_mode_active !== isActive || (isActive && sysConfig.workspace_path !== workspacePath)) {
            sysConfig.coding_mode_active = isActive;
            if (isActive) {
                sysConfig.workspace_path = workspacePath;
            }
            await window.electronAPI.saveConfigFile({ filename: 'config.json', data: sysConfig });
        }
    } catch (err) {
        console.error("Failed to sync coding mode to config.json:", err);
    }
}