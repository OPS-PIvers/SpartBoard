import { divIcon } from 'leaflet';

export const mapMarkerIcon = divIcon({
  className: '',
  html: '<div style="width:18px;height:18px;border-radius:9999px;background:var(--spart-accent, #ad2122);border:3px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.4)"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});
