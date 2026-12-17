/** Line drawings for the page links, on a 24 by 24 grid. */
const PATHS = {
  Today:
    "M12 4v1.5M12 18.5V20M4 12h1.5M18.5 12H20M8 12a4 4 0 1 0 8 0 4 4 0 0 0-8 0M6.3 6.3l1 1M16.7 16.7l1 1M17.7 6.3l-1 1M7.3 16.7l-1 1",
  Dashboard:
    "M5.5 4h4A1.5 1.5 0 0 1 11 5.500v6A1.5 1.5 0 0 1 9.5 13h-4A1.5 1.5 0 0 1 4 11.500v-6A1.5 1.5 0 0 1 5.5 4ZM4 16.500h7V20H4ZM13.5 4H20v3.500h-6.500ZM15 11h3.500a1.5 1.5 0 0 1 1.5 1.500v6a1.5 1.5 0 0 1-1.5 1.500H15a1.5 1.5 0 0 1-1.5-1.500v-6A1.5 1.5 0 0 1 15 11Z",
  "To-do": "m4 7 1.5 1.500L8.5 5.500M12 7h8M4 16l1.5 1.5 3-3M12 16h8",
  Agents:
    "M7 5h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-4l-4 3.500V17H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM9 11h.01M12 11h.01M15 11h.01",
  Map: "M6 8.500a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM18 20.500a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM8.5 6H15a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6.5",
  System:
    "M6 4.500h12A1.5 1.5 0 0 1 19.5 6v3.500A1.5 1.5 0 0 1 18 11H6a1.5 1.5 0 0 1-1.5-1.500V6A1.5 1.5 0 0 1 6 4.500ZM6 13h12a1.5 1.5 0 0 1 1.5 1.500V18a1.5 1.5 0 0 1-1.5 1.500H6A1.5 1.5 0 0 1 4.5 18v-3.500A1.5 1.5 0 0 1 6 13ZM8 7.75h.01M8 16.25h.01",
};

export function PageIcon({ page }: { page: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[page]} />
    </svg>
  );
}

/** The ring and dot from the app icon. */
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2" />
    </svg>
  );
}
