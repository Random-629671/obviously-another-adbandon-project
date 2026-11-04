export {};

declare global {
    interface Window {
        electronAPI: {
            loadHistorySession: (filename: string) => Promise<any>;
            getConfig: () => Promise<any>;
            onBotResponse: (callback: (payload: any) => void) => void;
            [key: string]: any;
        };
    }
}