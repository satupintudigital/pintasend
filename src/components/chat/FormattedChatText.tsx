import { parseChatBlocks, parseChatInline } from "@/lib/chatFormat";

function renderInline(text: string) {
  return parseChatInline(text).map((tok, idx) => {
    if (tok.type === "bold") {
      return (
        <strong key={idx} className="font-semibold">
          {tok.text}
        </strong>
      );
    }
    if (tok.type === "italic") {
      return <em key={idx}>{tok.text}</em>;
    }
    if (tok.type === "code") {
      return (
        <code key={idx} className="rounded bg-black/10 px-1 py-0.5 font-mono text-[0.88em]">
          {tok.text}
        </code>
      );
    }
    if (tok.type === "link") {
      return (
        <a
          key={idx}
          href={tok.href}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:opacity-80"
        >
          {tok.text}
        </a>
      );
    }
    return <span key={idx}>{tok.text}</span>;
  });
}

export function FormattedChatText({ text }: { text: string }) {
  const blocks = parseChatBlocks(text);
  if (blocks.length === 0) {
    return <p className="whitespace-pre-wrap break-words leading-relaxed">{text}</p>;
  }

  return (
    <div className="space-y-1.5 break-words leading-relaxed">
      {blocks.map((block, idx) => {
        if (block.type === "ol") {
          return (
            <ol key={idx} className="list-decimal space-y-1 pl-5">
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </ol>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={idx} className="list-disc space-y-1 pl-5">
              {block.items.map((item, j) => (
                <li key={j}>{renderInline(item)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}
