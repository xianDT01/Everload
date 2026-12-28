import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ApiBaseService } from './api-base.service';

export interface SetupStorage {
  root: string; relativePath: string; readable: boolean; writable: boolean;
  folders: { name: string; relativePath: string }[];
  songs: number; moreFolders: boolean;
}
export interface SetupStorageTest {
  problem: 'MISSING' | 'NOT_FOLDER' | 'NO_READ' | null; readable: boolean; writable: boolean;
  songs: number; folders: number; complete: boolean; freeBytes: number; sample: string | null; user: number | null;
}
export interface SetupLibrary { id: number; name: string; path: string; readable: boolean; writable: boolean; }
export type SetupPlatform = 'spotify' | 'youtube' | 'acoustid';

@Injectable({ providedIn: 'root' })
export class SetupService {
  constructor(private readonly http: HttpClient, private readonly api: ApiBaseService) {}
  private get base(): string { return `${this.api.backendUrl}/api/setup`; }
  status() { return this.http.get<{ required: boolean }>(`${this.base}/status`); }
  configuration() {
    return this.http.get<{ libraries: SetupLibrary[]; services: Record<SetupPlatform, boolean> }>(`${this.base}/configuration`);
  }
  storage(path = '') { return this.http.get<SetupStorage>(`${this.base}/storage`, { params: { path } }); }
  testStorage(path = '') { return this.http.post<SetupStorageTest>(`${this.base}/storage/test`, null, { params: { path } }); }
  songUrl(pathId: number, subPath: string, token: string): string {
    return `${this.api.backendUrl}/api/music/stream?pathId=${pathId}&subPath=${encodeURIComponent(subPath)}&token=${encodeURIComponent(token)}&quality=original`;
  }
  library(name: string, relativePath: string) {
    return this.http.post<SetupLibrary>(`${this.base}/library`, { name, relativePath });
  }
  save(platform: SetupPlatform, values: Record<string, string>) {
    return this.http.post<{ status: string }>(`${this.base}/integrations/${platform}`, values);
  }
  verify(platform: SetupPlatform) {
    return this.http.post<{ status: string }>(`${this.base}/integrations/${platform}/test`, {});
  }
}
