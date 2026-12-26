import { Injectable } from '@angular/core';
import { HttpClient, HttpEvent, HttpParams, HttpRequest } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface NasPath {
  id: number;
  name: string;
  path: string;
  description: string;
  readable: boolean;
  writable: boolean;
}

export interface NasFile {
  name: string;
  path: string;
  directory: boolean;
  size: number;
  lastModified: string;
}

export interface NasTrashItem {
  id: string;
  pathId: number;
  pathName: string;
  name: string;
  path: string;
  directory: boolean;
  size: number;
  deletedAt: number;
  deletedBy: string;
}

@Injectable({ providedIn: 'root' })
export class NasService {

  private readonly BASE: string = (() => {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    const port = typeof window !== 'undefined' ? window.location.port : '';
    return (host === 'localhost' || host === '127.0.0.1') && port === '4200'
      ? 'http://localhost:8080'
      : '';
  })();

  constructor(private readonly http: HttpClient) {}

  // Rutas NAS
  getPaths(): Observable<NasPath[]> {
    return this.http.get<NasPath[]>(`${this.BASE}/api/nas/paths`);
  }

  createPath(dto: Partial<NasPath>): Observable<NasPath> {
    return this.http.post<NasPath>(`${this.BASE}/api/nas/paths`, dto);
  }

  deletePath(id: number): Observable<any> {
    return this.http.delete(`${this.BASE}/api/nas/paths/${id}`);
  }

  // Explorador
  browse(pathId: number, subPath?: string): Observable<NasFile[]> {
    let params = new HttpParams();
    if (subPath) params = params.set('subPath', subPath);
    return this.http.get<NasFile[]>(`${this.BASE}/api/nas/browse/${pathId}`, { params });
  }

  mkdir(pathId: number, folderName: string, subPath?: string): Observable<any> {
    let params = new HttpParams().set('folderName', folderName);
    if (subPath) params = params.set('subPath', subPath);
    return this.http.post(`${this.BASE}/api/nas/browse/${pathId}/mkdir`, null, { params });
  }

  deleteFile(pathId: number, relativePath: string): Observable<any> {
    const params = new HttpParams().set('relativePath', relativePath);
    return this.http.delete(`${this.BASE}/api/nas/browse/${pathId}/delete`, { params });
  }

  // Papelera
  trashItems(): Observable<NasTrashItem[]> {
    return this.http.get<NasTrashItem[]>(`${this.BASE}/api/nas/trash`);
  }

  /** Moves a file or folder to the recycle bin, from where it can be restored. */
  trashFile(pathId: number, relativePath: string): Observable<NasTrashItem> {
    const params = new HttpParams().set('relativePath', relativePath);
    return this.http.post<NasTrashItem>(`${this.BASE}/api/nas/trash/${pathId}`, null, { params });
  }

  restoreTrash(pathId: number, id: string): Observable<unknown> {
    return this.http.post(`${this.BASE}/api/nas/trash/${pathId}/${id}/restore`, null);
  }

  purgeTrash(pathId: number, id: string): Observable<unknown> {
    return this.http.delete(`${this.BASE}/api/nas/trash/${pathId}/${id}`);
  }

  rename(pathId: number, relativePath: string, newName: string): Observable<any> {
    const params = new HttpParams()
      .set('relativePath', relativePath)
      .set('newName', newName);
    return this.http.put(`${this.BASE}/api/nas/browse/${pathId}/rename`, null, { params });
  }

  move(pathId: number, sourcePath: string, targetFolderPath: string): Observable<any> {
    let params = new HttpParams().set('sourcePath', sourcePath);
    if (targetFolderPath) params = params.set('targetFolderPath', targetFolderPath);
    return this.http.put(`${this.BASE}/api/nas/browse/${pathId}/move`, null, { params });
  }

  updateMetadata(pathId: number, relativePath: string, title: string, artist: string, album?: string, year?: string): Observable<any> {
    return this.http.put(`${this.BASE}/api/music/metadata`, { pathId, relativePath, title, artist, album, year });
  }

  uploadTrackCover(pathId: number, relativePath: string, image: File): Observable<any> {
    const formData = new FormData();
    formData.append('image', image);
    const params = new HttpParams().set('pathId', pathId).set('subPath', relativePath);
    return this.http.post(`${this.BASE}/api/music/cover`, formData, { params });
  }

  uploadFolderCover(pathId: number, folderPath: string, image: File): Observable<any> {
    const formData = new FormData();
    formData.append('image', image);
    let params = new HttpParams();
    if (folderPath) params = params.set('folderPath', folderPath);
    return this.http.post(`${this.BASE}/api/nas/browse/${pathId}/cover`, formData, { params });
  }

  uploadFiles(pathId: number, subPath: string | undefined, files: File[], relativePaths?: string[]): Observable<HttpEvent<any>> {
    const formData = new FormData();
    files.forEach((f, i) => {
      formData.append('files', f);
      if (relativePaths?.[i]) formData.append('paths', relativePaths[i]);
    });
    let params = new HttpParams();
    if (subPath) params = params.set('subPath', subPath);
    const req = new HttpRequest('POST', `${this.BASE}/api/nas/browse/${pathId}/upload`, formData, {
      params,
      reportProgress: true
    });
    return this.http.request(req);
  }

  downloadFile(pathId: number, relativePath: string): Observable<Blob> {
    const params = new HttpParams().set('relativePath', relativePath);
    return this.http.get(`${this.BASE}/api/nas/browse/${pathId}/download`, { params, responseType: 'blob' });
  }

  downloadFolderZip(pathId: number, relativePath: string): Observable<Blob> {
    const params = new HttpParams().set('relativePath', relativePath);
    return this.http.get(`${this.BASE}/api/nas/browse/${pathId}/download-zip`, { params, responseType: 'blob' });
  }

  copyFile(sourcePathId: number, sourcePath: string, destPathId: number, destPath: string): Observable<any> {
    const params = new HttpParams()
      .set('sourcePathId', sourcePathId)
      .set('sourcePath', sourcePath)
      .set('destPathId', destPathId)
      .set('destPath', destPath);
    return this.http.post(`${this.BASE}/api/nas/copy`, null, { params });
  }
}
