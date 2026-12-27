import Markdown from 'react-markdown';
import gfm from 'remark-gfm';

/** The assistant's own words. Only plain marks are drawn: no pictures, links or HTML, because the text can repeat what a document says. */
export default function Rich({ text }: { text: string }) {
  return (
    <div className="rich w-full">
      <Markdown remarkPlugins={[gfm]} skipHtml unwrapDisallowed allowedElements={['p', 'strong', 'em', 'ul', 'ol', 'li', 'code', 'pre', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'blockquote']}>{text}</Markdown>
    </div>
  );
}
