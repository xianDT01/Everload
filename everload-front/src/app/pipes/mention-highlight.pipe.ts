import { Pipe, PipeTransform } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

const LINK = /(https?:\/\/[^\s<>"']+)/gi;
const MAX_LABEL = 60;
const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Text of a message with its links and its mentions. Everything the person wrote is escaped before it becomes HTML. */
@Pipe({ name: 'mentionHighlight' })
export class MentionHighlightPipe implements PipeTransform {
  constructor(private readonly sanitizer: DomSanitizer) {}

  transform(content: string, currentUser = ''): SafeHtml {
    const html = content.split(LINK).map((part, index) => index % 2 ? this.link(part) : this.mentions(part, currentUser)).join('');
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }

  private mentions(text: string, currentUser: string): string {
    return escape(text).replace(/@(\w+)/g, (_, username: string) => {
      const cls = username === currentUser ? 'mention mention-self' : 'mention';
      return `<span class="${cls}">@${username}</span>`;
    });
  }

  private link(found: string): string {
    // The full stop or the bracket that closes the sentence is not part of the address.
    const address = found.replace(/[.,;:!?)\]]+$/, '');
    const label = address.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
    const shown = label.length > MAX_LABEL ? label.slice(0, MAX_LABEL) + '…' : label;
    return `<a href="${escape(address)}" target="_blank" rel="noopener noreferrer">${escape(shown)}</a>${escape(found.slice(address.length))}`;
  }
}
