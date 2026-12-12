import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, Plugin} from 'vite';

function unwrapAtBlocks(css: string, prefixRegex: RegExp): string {
  let result = css;
  let match: RegExpExecArray | null;
  const search = new RegExp(prefixRegex.source, 'g');

  while ((match = search.exec(result)) !== null) {
    const start = match.index;
    const openBrace = result.indexOf('{', start);
    if (openBrace === -1) break;

    let depth = 0;
    let end = -1;
    for (let i = openBrace; i < result.length; i++) {
      if (result[i] === '{') depth++;
      else if (result[i] === '}') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) break;

    const inner = result.slice(openBrace + 1, end);
    result = result.slice(0, start) + inner + result.slice(end + 1);
    search.lastIndex = start;
  }

  return result;
}

function unwrapParenFn(css: string, fnPrefix: string): string {
  let result = css;
  let idx = result.indexOf(fnPrefix);
  while (idx !== -1) {
    const startArgs = idx + fnPrefix.length;
    let depth = 1;
    let end = -1;
    for (let i = startArgs; i < result.length; i++) {
      if (result[i] === '(') depth++;
      else if (result[i] === ')') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) break;
    const inner = result.slice(startArgs, end);
    result = result.slice(0, idx) + inner + result.slice(end + 1);
    idx = result.indexOf(fnPrefix, idx);
  }
  return result;
}

function makeCssAndroid8Compatible(css: string): string {
  let out = css;
  // Unwrap @layer blocks and strip empty @layer statements so Chrome 58-98 (Android 8/9) parses all rules
  out = unwrapAtBlocks(out, /@layer\s+[a-zA-Z0-9_-]+\s*\{/);
  out = out.replace(/@layer\s+[a-zA-Z0-9_,\s-]+;/g, '');
  // Unwrap Tailwind's @supports defaults wrapper so border/shadow/ring vars initialize on Chrome 58+
  out = unwrapAtBlocks(out, /@supports\s*\(\(\(-webkit-hyphens:\s*none\)\)[^{]*\{/);
  // Remove @property rules not needed once defaults are unwrapped
  out = out.replace(/@property\s+--[a-zA-Z0-9_-]+\s*\{[^}]*\}/g, '');
  // Unwrap :where(...) (Chrome 88+) with balanced parens for Chrome 58+
  out = unwrapParenFn(out, ':where(');
  // Replace logical padding properties (Chrome 87+) with physical properties
  out = out.replace(/padding-inline:([^;{}]+)/g, 'padding-left:$1;padding-right:$1');
  out = out.replace(/padding-block:([^;{}]+)/g, 'padding-top:$1;padding-bottom:$1');
  // Replace :root, :host with :root
  out = out.replace(/:root\s*,\s*:host/g, ':root');
  return out;
}

function androidLegacyBuildPlugin(): Plugin {
  return {
    name: 'android-legacy-compat',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'asset' && file.fileName.endsWith('.css') && typeof file.source === 'string') {
          file.source = makeCssAndroid8Compatible(file.source);
        } else if (file.type === 'chunk' && file.isEntry) {
          // Wrap single entry chunk in IIFE so classic <script defer> works on Android 8 pre-module WebViews
          file.code = `(function(){${file.code}})();\n`;
        }
      }
    },
    transformIndexHtml(html) {
      return html
        .replace(
          /<script\s+type="module"\s+(?:crossorigin\s+)?src="([^"]+)"\s*><\/script>/g,
          '<script defer src="$1"></script>'
        )
        .replace(/<link\s+rel="stylesheet"\s+crossorigin\s+href="([^"]+)"\s*\/?>/g, '<link rel="stylesheet" href="$1" />');
    },
  };
}

export default defineConfig(() => {
  return {
    base: './',
    plugins: [react(), tailwindcss(), androidLegacyBuildPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      target: ['es2015', 'chrome58'],
      cssTarget: 'chrome58',
      modulePreload: false,
      rollupOptions: {
        output: {
          codeSplitting: false,
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
