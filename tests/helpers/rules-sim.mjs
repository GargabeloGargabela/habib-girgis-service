// A small interpreter for the part of the Firestore security-rules language that firestore.rules uses.
//
// Why it exists: the real rules engine only runs inside Firebase (or its emulator, which needs Java and a download),
// so nothing in this sandbox could ever EXECUTE the rules. This file reads the real rules text and runs it against
// a fake database, so the isolation scenarios (tests/rules/scenarios.mjs) are executed, not just read.
// It is not the real engine. Two safeguards keep it honest:
//   * anything it does not understand (an unknown function, method or syntax) throws SimError, it never guesses;
//   * every request is evaluated twice: "strict" (an error inside && / || makes the whole expression an error) and
//     "lenient" (the other operand may still decide, like CEL). A rules file that gives a different answer in the two
//     modes depends on error semantics, and the test fails.
// It also counts get()/exists() calls, to check the per-request limits (10 single request, 20 batched write).

export class SimError extends Error {}
class RuleError extends Error {} // an evaluation error: the allow statement that hits it does not grant access

export class Path {
  constructor(s) {
    this.s = s;
  }
}
export class Timestamp {
  constructor(ms) {
    this.ms = ms;
  }
}
export const TIME = new Timestamp(1700000000000); // request.time
const UNBOUND = Symbol('unbound'); // the {wildcard} of a collection query: its value is not known

// ---------------------------------------------------------------- tokenizer
function tokenize(src) {
  const toks = [];
  let i = 0;
  let afterMatch = false;
  const n = src.length;
  const line = () => src.slice(0, i).split('\n').length;
  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    if (afterMatch) {
      let j = i;
      while (j < n && !/\s/.test(src[j])) j++;
      toks.push({ t: 'matchpath', v: src.slice(i, j), line: line() });
      i = j;
      afterMatch = false;
      continue;
    }
    if (c === '/') {
      // a path literal inside an expression: /databases/$(database)/documents/owners/$(email)
      const parts = [];
      let lit = '';
      let j = i;
      const at = line();
      while (j < n) {
        const d = src[j];
        if (d === '$' && src[j + 1] === '(') {
          let depth = 0;
          let k = j + 1;
          for (; k < n; k++) {
            if (src[k] === '(') depth++;
            else if (src[k] === ')' && --depth === 0) break;
          }
          if (lit) parts.push({ lit });
          lit = '';
          parts.push({ expr: src.slice(j + 2, k) });
          j = k + 1;
        } else if (/[A-Za-z0-9_\-.@/]/.test(d)) {
          lit += d;
          j++;
        } else break;
      }
      if (lit) parts.push({ lit });
      toks.push({ t: 'path', parts, line: at });
      i = j;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      let out = '';
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') j++;
        out += src[j++];
      }
      toks.push({ t: 'str', v: out, line: line() });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < n && /[0-9.]/.test(src[j])) j++;
      toks.push({ t: 'num', v: Number(src.slice(i, j)), line: line() });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      const word = src.slice(i, j);
      toks.push({ t: 'id', v: word, line: line() });
      i = j;
      if (word === 'match') afterMatch = true;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['&&', '||', '==', '!=', '<=', '>='].includes(two)) {
      toks.push({ t: 'p', v: two, line: line() });
      i += 2;
      continue;
    }
    if ('{}()[],;:.=!<>+-*?%'.includes(c)) {
      toks.push({ t: 'p', v: c, line: line() });
      i++;
      continue;
    }
    throw new SimError(`rules tokenizer: unexpected character '${c}' at line ${line()}`);
  }
  toks.push({ t: 'eof', line: line() });
  return toks;
}

// ---------------------------------------------------------------- parser
const TYPE_NAMES = new Set(['string', 'bool', 'int', 'float', 'number', 'list', 'map', 'timestamp', 'path', 'null']);

function parseExpression(text) {
  return makeParser(tokenize(text)).expression(true);
}

function makeParser(toks) {
  let p = 0;
  const fail = (m) => {
    throw new SimError(`rules parser: ${m} (line ${toks[p].line}, token ${JSON.stringify(toks[p].v ?? toks[p].t)})`);
  };
  const isP = (v) => toks[p].t === 'p' && toks[p].v === v;
  const isId = (v) => toks[p].t === 'id' && toks[p].v === v;
  const eatP = (v) => (isP(v) ? p++ : fail(`expected '${v}'`));
  const eatId = (v) => (isId(v) ? p++ : fail(`expected '${v}'`));
  const name = () => (toks[p].t === 'id' ? toks[p++].v : fail('expected a name'));

  function args() {
    const out = [];
    eatP('(');
    while (!isP(')')) {
      out.push(expr());
      if (isP(',')) p++;
    }
    eatP(')');
    return out;
  }

  function primary() {
    const t = toks[p];
    if (t.t === 'num') return p++, { k: 'lit', v: t.v };
    if (t.t === 'str') return p++, { k: 'lit', v: t.v };
    if (t.t === 'path') return p++, { k: 'path', parts: t.parts.map((x) => (x.expr !== undefined ? { ast: parseExpression(x.expr) } : x)) };
    if (isP('(')) {
      p++;
      const e = expr();
      eatP(')');
      return e;
    }
    if (isP('[')) {
      p++;
      const items = [];
      while (!isP(']')) {
        items.push(expr());
        if (isP(',')) p++;
      }
      eatP(']');
      return { k: 'list', items };
    }
    if (isP('{')) {
      p++;
      const pairs = [];
      while (!isP('}')) {
        const key = toks[p].t === 'str' ? toks[p++].v : fail('map key must be a string');
        eatP(':');
        pairs.push([key, expr()]);
        if (isP(',')) p++;
      }
      eatP('}');
      return { k: 'map', pairs };
    }
    if (t.t === 'id') {
      p++;
      if (t.v === 'true') return { k: 'lit', v: true };
      if (t.v === 'false') return { k: 'lit', v: false };
      if (t.v === 'null') return { k: 'lit', v: null };
      if (isP('(')) return { k: 'call', name: t.v, args: args(), line: t.line };
      return { k: 'id', name: t.v, line: t.line };
    }
    return fail('unexpected token in an expression');
  }

  function postfix() {
    let e = primary();
    for (;;) {
      if (isP('.')) {
        p++;
        const n = name();
        e = isP('(') ? { k: 'mcall', obj: e, name: n, args: args() } : { k: 'field', obj: e, name: n };
      } else if (isP('[')) {
        p++;
        const a = expr();
        if (isP(':')) fail('slices are not supported by the simulator');
        eatP(']');
        e = { k: 'index', obj: e, idx: a };
      } else return e;
    }
  }
  function unary() {
    if (isP('!')) return p++, { k: 'not', e: unary() };
    if (isP('-')) return p++, { k: 'neg', e: unary() };
    return postfix();
  }
  function mul() {
    let l = unary();
    while (isP('*') || isP('%')) l = { k: 'bin', op: toks[p++].v, l, r: unary() };
    return l;
  }
  function add() {
    let l = mul();
    while (isP('+') || isP('-')) l = { k: 'bin', op: toks[p++].v, l, r: mul() };
    return l;
  }
  function rel() {
    let l = add();
    for (;;) {
      if (toks[p].t === 'p' && ['==', '!=', '<', '<=', '>', '>='].includes(toks[p].v)) l = { k: 'bin', op: toks[p++].v, l, r: add() };
      else if (isId('in')) l = (p++, { k: 'bin', op: 'in', l, r: add() });
      else if (isId('is')) {
        p++;
        const ty = name();
        if (!TYPE_NAMES.has(ty)) fail(`unknown type ${ty}`);
        l = { k: 'is', e: l, ty };
      } else return l;
    }
  }
  function and() {
    let l = rel();
    while (isP('&&')) {
      p++;
      l = { k: 'and', l, r: rel() };
    }
    return l;
  }
  function or() {
    let l = and();
    while (isP('||')) {
      p++;
      l = { k: 'or', l, r: and() };
    }
    return l;
  }
  function expr() {
    const c = or();
    if (isP('?')) {
      p++;
      const a = expr();
      eatP(':');
      return { k: 'cond', c, a, b: expr() };
    }
    return c;
  }

  function pattern(raw) {
    return raw
      .split('/')
      .filter(Boolean)
      .map((seg) => {
        const m = /^\{(\w+)(=\*\*)?\}$/.exec(seg);
        return m ? (m[2] ? { kind: 'rest', name: m[1] } : { kind: 'wild', name: m[1] }) : { kind: 'lit', v: seg };
      });
  }

  function block() {
    const b = { funcs: new Map(), allows: [], matches: [] };
    while (!isP('}') && toks[p].t !== 'eof') {
      if (isId('function')) {
        p++;
        const fname = name();
        eatP('(');
        const params = [];
        while (!isP(')')) {
          params.push(name());
          if (isP(',')) p++;
        }
        eatP(')');
        eatP('{');
        const lets = [];
        let ret = null;
        while (!isP('}')) {
          if (isId('let')) {
            p++;
            const v = name();
            eatP('=');
            lets.push([v, expr()]);
            eatP(';');
          } else if (isId('return')) {
            p++;
            ret = expr();
            eatP(';');
          } else fail('a function body holds let and return only');
        }
        eatP('}');
        if (!ret) fail(`function ${fname} has no return`);
        b.funcs.set(fname, { name: fname, params, lets, ret });
      } else if (isId('match')) {
        p++;
        if (toks[p].t !== 'matchpath') fail('expected a path after match');
        const pat = pattern(toks[p++].v);
        eatP('{');
        const inner = block();
        eatP('}');
        b.matches.push({ pattern: pat, ...inner });
      } else if (isId('allow')) {
        const line = toks[p].line;
        p++;
        const methods = [name()];
        while (isP(',')) {
          p++;
          methods.push(name());
        }
        let cond = { k: 'lit', v: false };
        if (isP(':')) {
          p++;
          eatId('if');
          cond = expr();
        }
        eatP(';');
        b.allows.push({ methods, cond, line });
      } else fail('unexpected statement');
    }
    return b;
  }

  return {
    expression(whole) {
      const e = expr();
      if (whole && toks[p].t !== 'eof') fail('unexpected text after the expression');
      return e;
    },
    program() {
      eatId('rules_version');
      eatP('=');
      p++;
      eatP(';');
      eatId('service');
      name();
      eatP('.');
      name();
      eatP('{');
      const root = block();
      eatP('}');
      return root;
    },
  };
}

// ---------------------------------------------------------------- static checks (typos fail at load time)
const BUILTIN_FUNCS = { exists: 1, get: 1 };
const METHODS = new Set(['size', 'lower', 'upper', 'matches', 'get', 'keys', 'values', 'diff', 'affectedKeys', 'hasOnly', 'hasAll', 'hasAny']);

function validateProgram(root) {
  const funcs = new Map();
  (function collect(b) {
    for (const [k, f] of b.funcs) funcs.set(k, f);
    b.matches.forEach(collect);
  })(root);
  const visit = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(visit);
    if (n.k === 'call') {
      const want = BUILTIN_FUNCS[n.name] ?? funcs.get(n.name)?.params.length;
      if (want === undefined) throw new SimError(`rules: unknown function ${n.name}() at line ${n.line}`);
      if (want !== n.args.length) throw new SimError(`rules: ${n.name}() takes ${want} argument(s), got ${n.args.length} (line ${n.line})`);
    }
    if (n.k === 'mcall' && !METHODS.has(n.name)) throw new SimError(`rules: the simulator does not know the method .${n.name}()`);
    for (const v of Object.values(n)) visit(v);
  };
  for (const f of funcs.values()) {
    visit(f.ret);
    f.lets.forEach(([, e]) => visit(e));
  }
  (function walk(b) {
    b.allows.forEach((a) => visit(a.cond));
    b.matches.forEach(walk);
  })(root);
}

// ---------------------------------------------------------------- values
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Path) && !(v instanceof Timestamp) && !v.__diff;

function eq(a, b) {
  if (a === b) return true;
  if (a instanceof Path && b instanceof Path) return a.s === b.s;
  if (a instanceof Timestamp && b instanceof Timestamp) return a.ms === b.ms;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]));
  if (isMap(a) && isMap(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && eq(a[k], b[k]));
  }
  return false;
}

function clone(v) {
  if (v instanceof Timestamp) return new Timestamp(v.ms);
  if (Array.isArray(v)) return v.map(clone);
  if (isMap(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));
  return v;
}

const typeOf = (v, ty) =>
  ({
    string: typeof v === 'string',
    bool: typeof v === 'boolean',
    int: Number.isInteger(v),
    float: typeof v === 'number' && !Number.isInteger(v),
    number: typeof v === 'number',
    list: Array.isArray(v),
    map: isMap(v),
    timestamp: v instanceof Timestamp,
    path: v instanceof Path,
    null: v === null,
  })[ty];

function field(o, name) {
  if (isMap(o)) {
    if (Object.hasOwn(o, name)) return o[name];
    throw new RuleError(`missing field ${name}`);
  }
  throw new RuleError(`.${name} on a value that is not a map`);
}

function callMethod(recv, name, args) {
  const bad = () => new RuleError(`.${name}() does not apply to this value`);
  if (typeof recv === 'string') {
    if (name === 'size') return recv.length;
    if (name === 'lower') return recv.toLowerCase();
    if (name === 'upper') return recv.toUpperCase();
    if (name === 'matches') return new RegExp(`^(?:${args[0]})$`).test(recv); // RE2 matches the WHOLE string
    throw bad();
  }
  if (Array.isArray(recv)) {
    const has = (x) => recv.some((y) => eq(x, y));
    if (name === 'size') return recv.length;
    if (name === 'hasOnly') return recv.every((x) => args[0].some((y) => eq(x, y)));
    if (name === 'hasAll') return args[0].every(has);
    if (name === 'hasAny') return args[0].some(has);
    throw bad();
  }
  if (recv && recv.__diff) {
    if (name !== 'affectedKeys') throw bad();
    const { a, b } = recv.__diff;
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !(Object.hasOwn(a, k) && Object.hasOwn(b, k) && eq(a[k], b[k])));
  }
  if (isMap(recv)) {
    if (name === 'get') return Object.hasOwn(recv, args[0]) ? recv[args[0]] : args[1];
    if (name === 'keys') return Object.keys(recv);
    if (name === 'values') return Object.values(recv);
    if (name === 'size') return Object.keys(recv).length;
    if (name === 'diff') return { __diff: { a: recv, b: args[0] } };
    throw bad();
  }
  throw bad();
}

// ---------------------------------------------------------------- evaluator
const DOCS_ROOT = '/databases/(default)/documents/';

function evaluate(node, env) {
  const { ctx } = env;
  const bool = (v) => {
    if (typeof v !== 'boolean') throw new RuleError('a condition is not a boolean');
    return v;
  };
  const attempt = (n) => {
    try {
      return { v: evaluate(n, env) };
    } catch (e) {
      if (e instanceof RuleError) return { err: e };
      throw e;
    }
  };
  switch (node.k) {
    case 'lit':
      return node.v;
    case 'list':
      return node.items.map((x) => evaluate(x, env));
    case 'map':
      return Object.fromEntries(node.pairs.map(([k, x]) => [k, evaluate(x, env)]));
    case 'path':
      return new Path(node.parts.map((x) => (x.ast ? String(evaluate(x.ast, env)) : x.lit)).join(''));
    case 'id': {
      for (let i = env.frames.length - 1; i >= 0; i--) {
        if (env.frames[i].vars.has(node.name)) {
          const v = env.frames[i].vars.get(node.name);
          if (v === UNBOUND) throw new RuleError(`${node.name} is not known in a collection query`);
          return v;
        }
      }
      if (node.name === 'request') return ctx.request;
      if (node.name === 'resource') {
        if (ctx.resource === undefined) throw new RuleError('resource does not exist for this request');
        return ctx.resource;
      }
      throw new SimError(`rules: unknown identifier ${node.name} (line ${node.line})`);
    }
    case 'field':
      return field(evaluate(node.obj, env), node.name);
    case 'index': {
      const o = evaluate(node.obj, env);
      const i = evaluate(node.idx, env);
      if (Array.isArray(o)) {
        if (!Number.isInteger(i) || i < 0 || i >= o.length) throw new RuleError('index out of range');
        return o[i];
      }
      return field(o, i);
    }
    case 'not':
      return !bool(evaluate(node.e, env));
    case 'neg': {
      const v = evaluate(node.e, env);
      if (typeof v !== 'number') throw new RuleError('negation of a non-number');
      return -v;
    }
    case 'is':
      return typeOf(evaluate(node.e, env), node.ty);
    case 'cond':
      return bool(evaluate(node.c, env)) ? evaluate(node.a, env) : evaluate(node.b, env);
    case 'and': {
      const a = attempt(node.l);
      if (a.err && !ctx.lenient) throw a.err;
      if (!a.err && bool(a.v) === false) return false;
      const b = attempt(node.r);
      if (!b.err && bool(b.v) === false) return false;
      if (a.err || b.err) throw a.err || b.err;
      return true;
    }
    case 'or': {
      const a = attempt(node.l);
      if (a.err && !ctx.lenient) throw a.err;
      if (!a.err && bool(a.v) === true) return true;
      const b = attempt(node.r);
      if (!b.err && bool(b.v) === true) return true;
      if (a.err || b.err) throw a.err || b.err;
      return false;
    }
    case 'bin': {
      const l = evaluate(node.l, env);
      const r = evaluate(node.r, env);
      switch (node.op) {
        case '==':
          return eq(l, r);
        case '!=':
          return !eq(l, r);
        case 'in':
          if (Array.isArray(r)) return r.some((x) => eq(l, x));
          if (isMap(r)) return typeof l === 'string' && Object.hasOwn(r, l);
          throw new RuleError('in needs a list or a map');
        case '+':
          if (typeof l === 'number' && typeof r === 'number') return l + r;
          if (typeof l === 'string' && typeof r === 'string') return l + r;
          if (Array.isArray(l) && Array.isArray(r)) return [...l, ...r];
          throw new RuleError('+ on values that cannot be added');
        case '-':
        case '*':
        case '%':
          if (typeof l !== 'number' || typeof r !== 'number') throw new RuleError(`${node.op} needs numbers`);
          return node.op === '-' ? l - r : node.op === '*' ? l * r : l % r;
        default: {
          const both = (typeof l === 'number' && typeof r === 'number') || (typeof l === 'string' && typeof r === 'string') || (l instanceof Timestamp && r instanceof Timestamp);
          if (!both) throw new RuleError(`${node.op} compares different types`);
          const [x, y] = l instanceof Timestamp ? [l.ms, r.ms] : [l, r];
          return node.op === '<' ? x < y : node.op === '<=' ? x <= y : node.op === '>' ? x > y : x >= y;
        }
      }
    }
    case 'mcall': {
      const recv = evaluate(node.obj, env);
      const args = node.args.map((x) => evaluate(x, env));
      return callMethod(recv, node.name, args);
    }
    case 'call': {
      const args = node.args.map((x) => evaluate(x, env));
      if (node.name === 'exists' || node.name === 'get') {
        const path = args[0];
        if (!(path instanceof Path) || !path.s.startsWith(DOCS_ROOT)) throw new RuleError(`${node.name}() needs a document path`);
        const key = path.s.slice(DOCS_ROOT.length);
        ctx.calls.push(`${node.name}:${key}`);
        if (node.name === 'exists') return ctx.db.has(key);
        if (!ctx.db.has(key)) throw new RuleError(`get(): ${key} does not exist`);
        return { data: clone(ctx.db.get(key)), id: key.split('/').pop() };
      }
      for (let i = env.frames.length - 1; i >= 0; i--) {
        const f = env.frames[i].funcs.get(node.name);
        if (!f) continue;
        const frame = { vars: new Map(f.params.map((pn, j) => [pn, args[j]])), funcs: new Map() };
        const inner = { ctx, frames: [...env.frames.slice(0, i + 1), frame] };
        for (const [v, e] of f.lets) frame.vars.set(v, evaluate(e, inner));
        return evaluate(f.ret, inner);
      }
      throw new SimError(`rules: unknown function ${node.name}()`);
    }
    default:
      throw new SimError(`rules: cannot evaluate ${node.k}`);
  }
}

// ---------------------------------------------------------------- matching
function matchPattern(pattern, segs) {
  const bind = {};
  let i = 0;
  for (const seg of pattern) {
    if (seg.kind === 'rest') {
      bind[seg.name] = new Path('/' + segs.slice(i).map((x) => (x === UNBOUND ? '*' : x)).join('/'));
      return { bind, rest: [] };
    }
    if (i >= segs.length) return null;
    if (seg.kind === 'lit' && segs[i] !== seg.v) return null;
    if (seg.kind === 'wild') bind[seg.name] = segs[i];
    i++;
  }
  return { bind, rest: segs.slice(i) };
}

const GROUPS = { read: ['get', 'list'], write: ['create', 'update', 'delete'] };
const covers = (methods, method) => methods.some((m) => m === method || GROUPS[m]?.includes(method));

function collectAllows(blocks, segs, frames, method, out) {
  for (const m of blocks) {
    const r = matchPattern(m.pattern, segs);
    if (!r) continue;
    const here = [...frames, { vars: new Map(Object.entries(r.bind)), funcs: m.funcs }];
    if (!r.rest.length) for (const a of m.allows) if (covers(a.methods, method)) out.push({ allow: a, frames: here });
    collectAllows(m.matches, r.rest, here, method, out);
  }
}

/**
 * Parses the rules text once. `check` answers one request:
 *   method  get | list | create | update | delete
 *   path    'services/a/members/m1' (a collection path for list)
 *   auth    null, or { email, verified }
 *   existing  the document as it is now (get / update / delete), data  the document as it will be (create / update)
 *   db      Map of 'collection/doc/...' -> data (what get() / exists() see)
 * Returns { allowed, calls, distinct, via } where `calls` counts every get()/exists() and `distinct` counts each document once.
 */
export function loadRules(text) {
  const root = makeParser(tokenize(text)).program();
  validateProgram(root);
  function run({ method, path, auth = null, existing, data, db, lenient }) {
    const docSegs = path.split('/').filter(Boolean);
    const segs = ['databases', '(default)', 'documents', ...docSegs, ...(method === 'list' ? [UNBOUND] : [])];
    const ctx = {
      db,
      lenient,
      calls: [],
      request: {
        auth: auth ? { uid: auth.email, token: { email: auth.email, email_verified: auth.verified !== false } } : null,
        time: TIME,
        method,
        resource: data === undefined ? undefined : { data },
      },
      resource: existing === undefined ? undefined : { data: existing, id: docSegs[docSegs.length - 1] },
    };
    if (ctx.request.resource === undefined) delete ctx.request.resource;
    const hits = [];
    collectAllows(root.matches, segs, [{ vars: new Map(), funcs: root.funcs }], method, hits);
    const trace = [];
    let via = null;
    for (const { allow, frames } of hits) {
      let result;
      try {
        result = evaluate(allow.cond, { ctx, frames }) === true;
      } catch (e) {
        if (!(e instanceof RuleError)) throw e;
        result = `error: ${e.message}`;
      }
      trace.push(`line ${allow.line}: ${result}`);
      if (result === true && !via) via = `line ${allow.line}`;
    }
    return { allowed: !!via, via, trace, calls: ctx.calls.length, distinct: new Set(ctx.calls.map((c) => c.split(':')[1])).size };
  }
  return {
    // Strict and lenient evaluation must agree (see the note at the top of the file).
    check(req) {
      const strict = run({ ...req, lenient: false });
      const lenient = run({ ...req, lenient: true });
      if (strict.allowed !== lenient.allowed) {
        throw new SimError(`the answer depends on error semantics (strict ${strict.allowed}, lenient ${lenient.allowed}) for ${req.method} ${req.path}: ${strict.trace.join('; ')} | ${lenient.trace.join('; ')}`);
      }
      return { ...strict, lenientCalls: lenient.calls };
    },
  };
}
