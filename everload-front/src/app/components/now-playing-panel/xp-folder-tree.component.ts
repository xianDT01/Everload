import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';
import { NasPath, NasService } from '../../services/nas.service';
import { parts, Place, samePlace } from './xp-explorer-files';

export interface TreeNode extends Place { name: string; depth: number; open: boolean; kids?: TreeNode[]; loading?: boolean; }

/** The folder tree of Windows Explorer. Each branch is asked for when it opens. */
@Component({
  selector: 'app-xp-folder-tree', standalone: true, imports: [CommonModule, TranslateModule], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="tree" [attr.aria-label]="'XPX.FOLDERS' | translate">
      <div *ngFor="let node of rows; trackBy: byPlace" class="row" role="treeitem" [attr.aria-expanded]="node.open" [attr.aria-selected]="is(node)" [class.on]="is(node)" [class.target]="over === node"
        [style.padding-left.px]="node.depth * 16 + 3" (dragover)="hover($event, node)" (dragleave)="over = null" (drop)="release($event, node)">
        <button type="button" class="sign" [class.leaf]="node.kids && !node.kids.length" [attr.aria-label]="(node.open ? 'XPX.COLLAPSE' : 'XPX.EXPAND') | translate" (click)="toggle(node)">{{ node.open ? '−' : '+' }}</button>
        <button type="button" class="name" (click)="picked.emit(node)" (dblclick)="toggle(node)"><i class="xpi" [ngClass]="node.pathId === null ? 'pc' : node.sub ? 'folder' : 'drive'"></i><span>{{ node.name || ('WINDOWS.MY_COMPUTER' | translate) }}</span></button>
      </div>
    </div>`,
  styleUrls: ['./xp-explorer-icons.css'],
  styles: [`:host{display:block;padding:4px 0;font:11px Tahoma,Verdana,sans-serif;color:#000} .row{display:flex;align-items:center;gap:3px;white-space:nowrap}
    button{border:0;padding:0;background:none;color:inherit;font:inherit;cursor:default} .sign{flex:none;width:9px;height:9px;border:1px solid #7b9ebd;background:#fff;font:9px/7px Tahoma,sans-serif;color:#000} .sign.leaf{visibility:hidden}
    .name{display:flex;align-items:center;gap:4px;min-height:18px} .name span{padding:1px 3px} .on .name span{background:#316ac5;color:#fff} .target .name span{background:#316ac5;color:#fff} .xpi{width:16px;height:16px} button:focus-visible{outline:1px dotted #000}`]
})
export class XpFolderTreeComponent implements OnChanges {
  @Input() drives: NasPath[] = [];
  @Input() place: Place = { pathId: null, sub: '' };
  /** Changes when folders were created, moved or deleted. */
  @Input() revision = 0;
  @Input() droppable = false;
  @Output() picked = new EventEmitter<Place>();
  @Output() dropped = new EventEmitter<{ event: DragEvent; place: Place }>();
  root: TreeNode = { pathId: null, sub: '', name: '', depth: 0, open: true, kids: [] };
  rows: TreeNode[] = [];
  over: TreeNode | null = null;

  constructor(private readonly nas: NasService, private readonly cdr: ChangeDetectorRef) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['drives']) this.root.kids = this.drives.map(drive => ({ pathId: drive.id, sub: '', name: drive.name, depth: 1, open: false }));
    if (changes['revision'] && !changes['revision'].firstChange) this.reload(this.root);
    if (changes['drives'] || changes['place']) this.reveal();
    this.flatten();
  }

  is(node: TreeNode): boolean { return samePlace(node, this.place); }
  byPlace(_: number, node: TreeNode): string { return `${node.pathId}:${node.sub}`; }

  toggle(node: TreeNode): void {
    node.open = !node.open;
    if (node.open && !node.kids) this.load(node);
    this.flatten();
  }

  hover(event: DragEvent, node: TreeNode): void {
    if (!this.droppable || node.pathId === null) return;
    event.preventDefault(); this.over = node;
  }
  release(event: DragEvent, node: TreeNode): void {
    this.over = null;
    if (!this.droppable || node.pathId === null) return;
    event.preventDefault(); this.dropped.emit({ event, place: { pathId: node.pathId, sub: node.sub } });
  }

  private load(node: TreeNode, then?: () => void): void {
    if (node.pathId === null || node.loading) return;
    node.loading = true;
    this.nas.browse(node.pathId, node.sub || undefined).subscribe({
      next: files => {
        const old = new Map((node.kids ?? []).map(kid => [kid.sub, kid]));
        node.kids = files.filter(file => file.directory).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
          .map(file => old.get(file.path) ?? { pathId: node.pathId, sub: file.path, name: file.name, depth: node.depth + 1, open: false });
        this.done(node); then?.();
      },
      error: () => { node.kids ??= []; this.done(node); }
    });
  }
  private done(node: TreeNode): void { node.loading = false; this.flatten(); this.cdr.markForCheck(); }

  private reload(node: TreeNode): void {
    if (node.pathId === null) { node.kids?.forEach(kid => this.reload(kid)); return; }
    if (node.open) this.load(node, () => node.kids?.forEach(kid => this.reload(kid))); else node.kids = undefined;
  }

  /** Opens the branches that lead to the current folder, and the folder itself. */
  private reveal(node = this.root.kids?.find(kid => kid.pathId === this.place.pathId), left = parts(this.place.sub)): void {
    if (!node) return;
    node.open = true;
    if (!left.length) {
      if (!node.kids) this.load(node);
      return;
    }
    const next = () => this.reveal(node.kids?.find(kid => kid.name === left[0]), left.slice(1));
    if (node.kids) next(); else this.load(node, () => { next(); this.flatten(); });
  }

  private flatten(): void {
    const rows: TreeNode[] = [];
    const walk = (node: TreeNode) => { rows.push(node); if (node.open) node.kids?.forEach(walk); };
    walk(this.root); this.rows = rows;
  }
}
