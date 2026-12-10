import { Fragment } from "react";

/** Plain model text with safe clickable citations; never interprets HTML. */
export function ResearchText({ text }: { text: string }) {
  return (
    <div className="my-4 whitespace-pre-wrap break-words leading-relaxed">
      {text.split(/(https?:\/\/[^\s<>"\])]+)/g).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer" className="underline break-all">
            {part}
          </a>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </div>
  );
}
