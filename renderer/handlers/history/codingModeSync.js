export async function syncCodingModeConfig(isActive, workspacePath = '') {
    try {
        if (window.electronAPI && typeof window.electronAPI.updateWorkspaceSettings === 'function') {
            return await window.electronAPI.updateWorkspaceSettings({
                coding_mode_active: Boolean(isActive),
                workspace_path: isActive ? workspacePath : ''
            });
        }

        // Fallback an toàn nếu chưa nạp kịp IPC updateWorkspaceSettings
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