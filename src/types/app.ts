export interface AppItem {
  id: string;
  order: string;
  name: string;
  version: string;
  size: string;
  apkUrl: string;
  available?: boolean;
}

export interface DownloadToast {
  id: string;
  appName: string;
  fileName: string;
  size: string;
  isError?: boolean;
  message?: string;
}
