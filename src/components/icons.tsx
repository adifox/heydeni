export function Icon({
  name,
  size = 20,
}: {
  name:
    | "hotel"
    | "chat"
    | "book"
    | "check"
    | "logout"
    | "spark"
    | "link"
    | "document"
    | "camera"
    | "shield";
  size?: number;
}) {
  const paths = {
    document: <path d="M6 3h8l4 4v14H6ZM14 3v5h4M9 12h6m-6 4h6" />,
    camera: (
      <>
        <path d="M3 7h4l2-3h6l2 3h4v13H3Z" />
        <circle cx="12" cy="13" r="4" />
      </>
    ),
    hotel: (
      <>
        <path d="M4 21V5l8-3 8 3v16M2 21h20M9 21v-5h6v5" />
        <path d="M8 7h1m6 0h1M8 11h1m6 0h1" />
      </>
    ),
    chat: (
      <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5a9.5 9.5 0 0 1 19 0ZM7 10h10M7 14h6" />
    ),
    book: (
      <>
        <path d="M12 5v16M12 5C9 3 5 3 2 4v15c4-1 7-1 10 2 3-3 6-3 10-2V4c-3-1-7-1-10 1Z" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    logout: (
      <>
        <path d="M9 4H4v16h5M9 12h12m-4-4 4 4-4 4" />
      </>
    ),
    spark: (
      <>
        <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" />
      </>
    ),
    link: (
      <>
        <path d="m10 13 4-4m-5 7-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m0 1 2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0" />
      </>
    ),
    shield: (
      <>
        <path d="m12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6l9-4Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
export function Brand({ beta = false }: { beta?: boolean }) {
  return (
    <span className="brand">
      <span className="brand-mark">d</span>
      <span>
        heydeni<span className="brand-period">.</span>
      </span>
      {beta && <span className="brand-beta">Beta</span>}
    </span>
  );
}
