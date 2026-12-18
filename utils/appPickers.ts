import { closeSelectMenu } from './selectMenu';
import { closeDatePicker } from './datePicker';
import { closeSuggestions } from './suggestionList';
import { setAppPickersEnabled } from './pickerPanel';

export const switchAppPickers = (on: boolean) => {
  setAppPickersEnabled(on);
  if (on) return;
  closeSelectMenu();
  closeDatePicker();
  closeSuggestions();
};
