// Shared radar engine (D68): types for the TypeScript sites. Do not edit a copy in a site's repo.
/**
 * Board Tech Radar (D50): reading sources. RSS 2.0, RSS 1.0 (RDF) and Atom, parsed without a DOM (Workers have none),
 * robots.txt honoured for article pages, and feed discovery for a site address typed in /admin.
 * We keep the title, link, date and a short snippet. Article text is read only to analyse it: a short excerpt is kept for
 * the fact check and nothing is republished.
 */
import type { DB } from './radar-types.js';
export type FeedItem = {
    title: string;
    url: string;
    snippet: string;
    published: string | null;
};
export declare const decode: (s: string) => string;
/** Text of HTML or XML: tags dropped, entities decoded, white space collapsed. */
export declare const textOf: (s: string) => string;
/** A date in any of the shapes feeds use (RFC 822, ISO, "Nov 19, 2026", "Thursday, November 19, 2026 - 17:19"). */
export declare function parseDate(s: string): string | null;
/** Items of an RSS or Atom document, newest first as the feed gives them, at most `max`. */
export declare function parseFeed(xml: string, base: string, max?: number): FeedItem[];
/**
 * A public web address we may fetch: http(s) on the default port, a host name (no IP address, no local name), not this
 * site. Feed links are written by third parties, so every address and every redirect is checked.
 */
export declare function safeUrl(raw: string): URL | null;
/**
 * Fetches a page as text, at most `maxBytes`. Redirects are followed by hand (at most 3), each address checked with
 * safeUrl and, when given, `allowed` (robots.txt for the new host).
 */
export declare function getText(url: string, accept: string, maxBytes?: number, timeoutMs?: number, allowed?: (u: URL) => Promise<boolean>): Promise<{
    status: number;
    text: string;
    type: string;
    url: string;
}>;
export declare function fetchFeed(url: string): Promise<{
    ok: boolean;
    items: FeedItem[];
    error?: string;
}>;
/** A feed error in words the admin can act on (D63). */
export declare function plainError(e: string | null | undefined): string;
/** Should a failing feed be looked for again on its site? (moved or replaced, not blocked) */
export declare const mayHaveMoved: (e: string | undefined) => boolean;
/** Finds the feed of a page (its <link rel="alternate">), or returns the address itself when it is a feed. */
export declare function discoverFeed(url: string): Promise<{
    feed: string | null;
    title: string | null;
    error?: string;
}>;
/** Disallow rules that apply to us (our agent name or *) in a robots.txt. */
export declare function robotsRules(txt: string): string[];
/** True when robots.txt lets us read this path (longest matching rule wins; Allow wins a tie). */
export declare function robotsAllow(rules: string[], path: string): boolean;
/** robots.txt path patterns: "*" is any run of characters, a final "$" anchors the end. Linear time (no regex). */
export declare function globMatch(pattern: string, path: string): boolean;
export declare function mayRead(db: DB, url: string): Promise<boolean>;
/** The readable text of an article page: the <article> (or <main>) paragraphs, at most `max` characters. */
export declare function articleText(html: string, max?: number): string;
export declare function readArticle(db: DB, url: string): Promise<{
    text: string;
    note: string;
}>;
