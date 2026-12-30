import { Component } from '@angular/core';

/** What Everload is, what it does and who makes it. */
@Component({
  selector: 'app-about-app',
  templateUrl: './about-app.component.html',
  styleUrls: ['../info-pages/info-page.css', './about-app.component.css']
})
export class AboutAppComponent {
  readonly FEATURES = [
    { id: 'LIBRARY', icon: 'library_music' }, { id: 'YTMUSIC', icon: 'play_circle' }, { id: 'ROOMS', icon: 'groups' },
    { id: 'DESKTOP', icon: 'desktop_windows' }, { id: 'FOR_YOU', icon: 'auto_awesome' }, { id: 'DOWNLOADS', icon: 'download' }
  ];
  readonly SITES = [
    { name: 'YouTube', route: '/youtube-downloads', image: '/assets/youtube-icon-logo-719479.png' },
    { name: 'Spotify', route: '/spotify-downloads', image: '/assets/Spotify.png' },
    { name: 'TikTok', route: '/tiktok-downloads', image: '/assets/tiktok_logo.png' },
    { name: 'Instagram', route: '/instagram-downloads', image: '/assets/instagram-icon.png' },
    { name: 'Facebook', route: '/facebook-downloads', image: '/assets/fb sin fondo.png' },
    { name: 'X', route: '/twitter-downloads', image: '/assets/twitter-icon.png' }
  ];
}
