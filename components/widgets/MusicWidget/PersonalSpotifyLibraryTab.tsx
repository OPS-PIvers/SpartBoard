export interface SpotifyPlayablePick {
  type: 'track' | 'playlist' | 'album';
  uri: string;
}
