import { useCallback, useEffect, useState } from "react";
import { api, messageOf } from "../api";
import { Dialog } from "./Dialog";

interface TokenInfo { id: string; label: string; created_at: string; expires_at: string }

const url = `${location.origin}/mcp`;
const setups = (token: string) => ({
  Cursor: { where: "Put this in .cursor/mcp.json", code: JSON.stringify({ mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2) },
  "Claude Desktop": {
    where: "Settings, Developer, Edit Config. Needs Node.js. Restart Claude after saving.",
    code: JSON.stringify({ mcpServers: { twiggy: { command: "npx", args: ["-y", "mcp-remote", url, "--header", "Authorization:${TWIGGY_AUTH}"], env: { TWIGGY_AUTH: `Bearer ${token}` } } } }, null, 2),
  },
  "MCP Inspector": { where: "Run this in a terminal", code: `npx @modelcontextprotocol/inspector --cli ${url} --transport http --header "Authorization: Bearer ${token}" --method tools/list` },
});

export function ConnectDialog({ onClose }: { onClose: () => void }) {
  const [tokens, setTokens] = useState<TokenInfo[]>([]);
  const [fresh, setFresh] = useState("");
  const [tab, setTab] = useState<keyof ReturnType<typeof setups>>("Cursor");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => void api<TokenInfo[]>("/tokens").then(setTokens).catch((e) => setError(messageOf(e))), []);
  useEffect(load, [load]);

  const create = async () => {
    try {
      setFresh((await api<{ token: string }>("/tokens", { method: "POST", body: { label: "AI app" } })).token);
      load();
    } catch (problem) {
      setError(messageOf(problem));
    }
  };
  const setup = setups(fresh || "YOUR_TOKEN")[tab];

  return (
    <Dialog title="Order from other AI apps" onClose={onClose}>
      <p>Any app that supports MCP can order for you with the same tools Genie uses. It needs a token, and your diet and allergies still apply.</p>
      <button className="btn btn-main mt-4" onClick={create}>Create a token</button>
      {fresh && <p className="mt-3 rounded-lg bg-turmeric-pale px-4 py-3">This is shown only once, so copy it now. Treat it like a password.<code className="mt-1 block text-sm break-all">{fresh}</code></p>}
      {error && <p role="alert" className="mt-3 text-chilli">{error}</p>}

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="App">
        {(Object.keys(setups("")) as (typeof tab)[]).map((name) => (
          <button key={name} aria-pressed={tab === name} className={`btn min-h-10 ${tab === name ? "btn-main" : "btn-plain"}`} onClick={() => { setTab(name); setCopied(false); }}>{name}</button>
        ))}
      </div>
      <p className="mt-3 text-soft">{setup.where}</p>
      <pre className="mt-2 overflow-x-auto rounded-lg bg-paper p-4 text-sm">{setup.code}</pre>
      <button className="btn btn-plain mt-2" onClick={() => void navigator.clipboard.writeText(setup.code).then(() => setCopied(true))}>{copied ? "Copied" : "Copy"}</button>

      {tokens.length > 0 && (
        <>
          <h3 className="mt-6 font-semibold">Active tokens</h3>
          <ul className="divide-y divide-steel-dark">
            {tokens.map((token) => (
              <li key={token.id} className="flex items-center justify-between py-2">
                <span>{token.label}<span className="block text-soft">Works until {new Date(token.expires_at).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}</span></span>
                <button className="min-h-10 font-semibold text-chilli underline underline-offset-4" onClick={() => void api(`/tokens/${token.id}`, { method: "DELETE" }).then(load)}>Remove</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Dialog>
  );
}
