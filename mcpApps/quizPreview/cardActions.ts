export interface CardActions {
  ask: (text: string) => Promise<boolean>;
  expand: () => void;
  open: (url: string) => void;
}
