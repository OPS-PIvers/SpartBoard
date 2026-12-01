import { useEffect, useState } from 'react';

// Today's date, refreshed just after local midnight so a board left open overnight shows the new day.
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const now = new Date();
    const midnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1
    );
    const id = setTimeout(
      () => setToday(new Date()),
      midnight.getTime() - now.getTime() + 1000
    );
    return () => clearTimeout(id);
  }, [today]);
  return today;
}
