export interface ElectronHttpProxyResponse {
  ok: boolean;
  status: number;
  statusText: string;
  bodyText: string;
  error?: string;
}

export interface IrpElectronBridge {
  isElectron: true;
  platform: string;
  fetchOsmJson: (url: string) => Promise<ElectronHttpProxyResponse>;
  saveFileDialog: (options: {
    defaultPath: string;
    filters: Array<{ name: string; extensions: string[] }>;
    content: string;
  }) => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
}

declare global {
  interface Window {
    irpElectron?: IrpElectronBridge;
  }
}

export {};
