#!/usr/bin/env python3
import re
from dataclasses import dataclass, field
from pathlib import Path

KEYWORDS = {"if","else","for","while","match","return","let","in","fn","test","needs","fails","catch","provide","defer","and","or","not","as","is","move","mut","priv","pub","true","false","break","continue","namespace","struct","enum","const","use","import","spawn","select","loop","try","with"}

@dataclass
class Tok:
    kind: str
    val: str
    line: int
    pos: int

def lex(text):
    toks = []
    i, line, n = 0, 1, len(text)
    while i < n:
        c = text[i]
        if c == "\n":
            line += 1; i += 1; continue
        if c.isspace():
            i += 1; continue
        if text.startswith("//", i):
            j = text.find("\n", i)
            i = n if j < 0 else j
            continue
        if text.startswith("/*", i):
            depth = 1; i += 2
            while i < n and depth:
                if text.startswith("/*", i): depth += 1; i += 2
                elif text.startswith("*/", i): depth -= 1; i += 2
                else:
                    if text[i] == "\n": line += 1
                    i += 1
            continue
        if c == '"':
            j = i + 1
            depth = 0  # inside ${...} of this string, quotes do not end it
            while j < n:
                ch = text[j]
                if ch == "\\":
                    j += 2; continue
                if ch == "\n": line += 1
                if depth == 0 and ch == '"': break
                if depth == 0 and text.startswith("${", j):
                    depth = 1; j += 2; continue
                if depth > 0:
                    if ch == '"':
                        j += 1
                        while j < n and text[j] != '"':
                            if text[j] == "\\": j += 1
                            if j < n and text[j] == "\n": line += 1
                            j += 1
                    elif ch == "{": depth += 1
                    elif ch == "}": depth -= 1
                j += 1
            # String interpolations `${...}` hold code: emit their tokens too.
            body = text[i+1:j]
            k = 0
            while True:
                a = body.find("${", k)
                if a < 0: break
                depth = 1; b = a + 2
                while b < len(body) and depth:
                    if body[b] == "{": depth += 1
                    elif body[b] == "}": depth -= 1
                    b += 1
                inner = body[a+2:b-1]
                for t in lex(inner):
                    toks.append(Tok(t.kind, t.val, line, i + 1 + a + 2 + t.pos))
                k = b
            toks.append(Tok("str", body, line, i))
            i = j + 1
            continue
        if c == "'":
            m = re.match(r"'(\\.|[^'\\])'", text[i:])
            if m:
                toks.append(Tok("str", m.group(1), line, i)); i += len(m.group(0)); continue
        m = re.match(r"[A-Za-z_][A-Za-z0-9_]*", text[i:])
        if m:
            toks.append(Tok("id", m.group(0), line, i)); i += len(m.group(0)); continue
        m = re.match(r"[0-9][0-9_]*(\.[0-9]+)?", text[i:])
        if m:
            toks.append(Tok("num", m.group(0), line, i)); i += len(m.group(0)); continue
        two = text[i:i+2]
        if two in ("->","=>","==","!=","<=",">=","&&","||","..","::","??","<<",">>","+=","-=","*=","/=","?."):
            toks.append(Tok("punct", two, line, i)); i += 2; continue
        toks.append(Tok("punct", c, line, i)); i += 1
    return toks

@dataclass
class Def:
    kind: str
    name: str
    short: str
    pkg: str
    path: str
    line: int
    start: int
    end: int
    params: list = field(default_factory=list)
    exported_wasm: bool = False

    @property
    def key(self):
        return (self.path, self.line, self.name)

@dataclass
class Call:
    name: str
    recv: str | None
    caller: Def
    line: int
    args: list
    guard: tuple | None
    tok_index: int

class File:
    def __init__(self, path, rel, pkg):
        self.path, self.rel, self.pkg = path, rel, pkg
        self.text = path.read_text(encoding="utf-8")
        self.toks = lex(self.text)

def split_args(toks, i):
    depth = 0
    args, cur = [], []
    j = i
    while j < len(toks):
        t = toks[j]
        if t.kind == "punct" and t.val in "([{":
            depth += 1
            if depth == 1:
                j += 1; continue
        elif t.kind == "punct" and t.val in ")]}":
            depth -= 1
            if depth == 0:
                if cur or args: args.append(cur)
                return args, j + 1
        if depth == 1 and t.kind == "punct" and t.val == ",":
            args.append(cur); cur = []
        else:
            cur.append(t)
        j += 1
    return args, j

def match_brace(toks, i):
    depth = 0
    j = i
    while j < len(toks):
        t = toks[j]
        if t.kind == "punct" and t.val == "{": depth += 1
        elif t.kind == "punct" and t.val == "}":
            depth -= 1
            if depth == 0: return j
        j += 1
    return len(toks)

def parse_defs(f):
    toks = f.toks
    defs = []
    i = 0
    while i < len(toks):
        t = toks[i]
        if t.kind == "id" and t.val == "fn" and (i == 0 or not (toks[i-1].kind == "punct" and toks[i-1].val == ".")):
            j = i + 1
            parts = []
            while j < len(toks) and toks[j].kind == "id":
                parts.append(toks[j].val); j += 1
                if j < len(toks) and toks[j].kind == "punct" and toks[j].val == "." and j+1 < len(toks) and toks[j+1].kind == "id":
                    j += 1; continue
                break
            name = ".".join(parts)
            if j < len(toks) and toks[j].kind == "punct" and toks[j].val == "<":
                d = 0
                while j < len(toks):
                    if toks[j].val == "<": d += 1
                    elif toks[j].val == ">":
                        d -= 1
                        if d == 0: j += 1; break
                    j += 1
            params = []
            if j < len(toks) and toks[j].val == "(":
                raw, after = split_args(toks, j)
                for a in raw:
                    ids = [x.val for x in a if x.kind == "id" and x.val != "mut"]
                    params.append(ids[0] if ids else "")
                j = after
            k = j
            while k < len(toks):
                if toks[k].kind == "id" and toks[k].val in ("needs", "fails") and k + 1 < len(toks) and toks[k+1].val == "{":
                    k = match_brace(toks, k + 1) + 1
                    continue
                if toks[k].kind == "punct" and toks[k].val == "{":
                    break
                if toks[k].kind == "id" and toks[k].val in ("fn", "test"):
                    break
                k += 1
            if k < len(toks) and toks[k].val == "{":
                end = match_brace(toks, k)
                exported = any(toks[x].val == "@export" for x in range(max(0, i-6), i))
                defs.append(Def("fn", name, parts[-1] if parts else "", f.pkg, f.rel, t.line, k, end + 1, params, exported))
                i = k + 1
                continue
        if t.kind == "id" and t.val == "test" and i + 1 < len(toks) and toks[i+1].kind == "str":
            title = toks[i+1].val
            k = i + 2
            while k < len(toks) and toks[k].val != "{": k += 1
            end = match_brace(toks, k)
            defs.append(Def("test", title, title, f.pkg, f.rel, t.line, k, end + 1))
            i = k + 1
            continue
        i += 1
    return defs

def enclosing(defs, idx):
    best = None
    for d in defs:
        if d.start <= idx < d.end:
            if best is None or d.start > best.start:
                best = d
    return best

def guard_before(toks, i):
    def opener(j):
        # j at '}': find its '{'
        depth = 0
        while j >= 0:
            if toks[j].kind == "punct" and toks[j].val == "}": depth += 1
            elif toks[j].kind == "punct" and toks[j].val == "{":
                depth -= 1
                if depth == 0: return j
            j -= 1
        return -1
    def seg_start(i, skip_blocks=True):
        j = i - 1
        while j >= 0:
            t = toks[j]
            if t.kind == "punct" and t.val == "}":
                if skip_blocks:
                    j = opener(j) - 1
                    continue
                break
            if t.kind == "punct" and t.val in ("{", ";"):
                break
            j -= 1
        return j
    j = seg_start(i)
    seg = toks[j+1:i]
    # The call sits in a block: look at the block's header instead, if the block is a branch body.
    if j >= 0 and toks[j].kind == "punct" and toks[j].val == "{" and not any(x.val in ("if", "=>") for x in seg):
        h = seg_start(j, skip_blocks=False)
        header = toks[h+1:j]
        if header and (header[0].val == "if" or any(x.val == "=>" for x in header)):
            seg = header + seg
    for k in range(len(seg) - 1, 0, -1):
        if seg[k].kind == "punct" and seg[k].val == "=>":
            lit = seg[k-1]
            if lit.kind in ("str", "num"):
                return ("match", lit.val)
            break
    for k in range(len(seg)):
        if seg[k].kind == "id" and seg[k].val == "if":
            rest = seg[k+1:]
            for q in range(len(rest) - 2):
                if rest[q+1].kind == "punct" and rest[q+1].val == "==" and rest[q+2].kind in ("str", "num"):
                    subj = tuple((x.kind, x.val) for x in rest[:q+1])
                    if any(x.val == "||" for x in rest):
                        return None
                    return ("if", subj, rest[q+2].val)
            return None
    return None

def find_calls(f, defs):
    toks = f.toks
    calls = []
    for i, t in enumerate(toks):
        if t.kind != "id" or t.val in KEYWORDS:
            continue
        if i + 1 >= len(toks) or not (toks[i+1].kind == "punct" and toks[i+1].val == "("):
            continue
        prev = toks[i-1] if i > 0 else None
        if prev is not None and prev.kind == "id" and prev.val == "fn":
            continue
        recv = None
        if prev is not None and prev.kind == "punct" and prev.val == "." and i >= 2 and toks[i-2].kind == "id":
            recv = toks[i-2].val
        d = enclosing(defs, i)
        if d is None:
            continue
        args, _ = split_args(toks, i + 1)
        c_=Call(t.val, recv, d, t.line, args, guard_before(toks, i), i)
        c_.toks=toks
        calls.append(c_)
    return calls


class AppModel:
    """Definitions, resolved calls and the reverse call graph of one exported app."""

    def __init__(self, root):
        self.root = Path(root)
        self.files = {}
        self.defs = []
        self.calls = []
        for f in sorted(self.root.rglob("*.blood")):
            rel = str(f.relative_to(self.root))
            pkg = rel.split("/")[0] if "/" in rel else ""
            F = File(f, rel, pkg)
            self.files[rel] = F
            ds = parse_defs(F)
            self.defs += ds
            self.calls += find_calls(F, ds)
        self.pkgs = {d.pkg for d in self.defs}
        self.by_short = {}
        for d in self.defs:
            if d.kind == "fn":
                self.by_short.setdefault(d.short, []).append(d)
        self.bykey = {d.key: d for d in self.defs}
        self.filesrc = {rel: F.text for rel, F in self.files.items()}
        self.types = Types(self.root, self.defs, self.filesrc)
        self.param_types = {d.key: self._param_types(d) for d in self.defs if d.kind == "fn"}
        self.fwd = {}
        self.rev = {}
        for c in self.calls:
            for d in self.resolve(c):
                self.fwd.setdefault(c.caller.key, []).append((d.key, c))
                self.rev.setdefault(d.key, []).append(c)

    def _param_types(self, d):
        import re
        lines = self.filesrc[d.path].split("\n")
        txt = " ".join(lines[d.line - 1:d.line + 3])
        m = re.search(r"fn\s+[A-Za-z0-9_.]+\s*(<[^>]*>)?\s*\((.*)", txt)
        out = {}
        if not m:
            return out
        depth, cur, parts = 0, "", []
        for ch in m.group(2):
            if ch in "([{<":
                depth += 1
            if ch in ")]}>":
                if depth == 0 and ch == ")":
                    break
                depth -= 1
            if ch == "," and depth == 0:
                parts.append(cur); cur = ""
            else:
                cur += ch
        parts.append(cur)
        for p in parts:
            mm = re.match(r"\s*(?:mut\s+)?([a-z_][A-Za-z0-9_]*)\s*:\s*(.+)", p)
            if mm:
                names = re.findall(r"[A-Za-z_][A-Za-z0-9_]*", mm.group(2).strip().split("<")[0])
                if names:
                    out[mm.group(1)] = names[-1]
        return out

    def recv_type(self, c):
        toks = c.toks
        i = c.tok_index
        if i >= 4 and toks[i - 1].val == "." and toks[i - 3].val == "." and toks[i - 4].kind == "id":
            obj = toks[i - 4].val
            ot = self.types.var_type(c.caller, obj, c.line, self.param_types)
            if obj[0].isupper():
                ot = obj
            if ot and c.recv in self.types.fields.get(ot, {}):
                return self.types.fields[ot][c.recv]
            return None
        return self.types.var_type(c.caller, c.recv, c.line, self.param_types)

    def resolve(self, c):
        """Resolve a call to definitions by name, package qualifier and receiver type.

        Unlike bleedwire, a method call whose receiver type cannot be worked out is not
        linked to every method with that name. So this graph can be smaller than
        bleedwire's, never larger for that reason.
        """
        cands = self.by_short.get(c.name, [])
        if not cands:
            return []
        if c.recv in self.pkgs:
            return [d for d in cands if d.pkg == c.recv and "." not in d.name]
        if c.recv is None:
            return [d for d in cands if d.pkg == c.caller.pkg and "." not in d.name]
        meth = [d for d in cands if "." in d.name]
        if c.recv[0].isupper():
            return [d for d in meth if d.name.split(".")[0] == c.recv]
        t = self.recv_type(c)
        if t:
            return [d for d in meth if d.name.split(".")[0] == t]
        if len(meth) > 1:
            return []
        return meth

    def find(self, symbol):
        pkg, name = symbol.split(".", 1)
        return [d for d in self.defs if d.pkg == pkg and d.name == name and d.kind == "fn"]

    def call_sites(self, symbol):
        """(caller path, caller line, caller name, call line) for resolved calls to symbol."""
        out = set()
        for d in self.find(symbol):
            for c in self.rev.get(d.key, []):
                out.add((c.caller.path, c.caller.line, c.caller.name, c.line))
        return out

    def impact(self, symbol):
        seen = set()
        stack = [d.key for d in self.find(symbol)]
        while stack:
            k = stack.pop()
            for c in self.rev.get(k, []):
                if c.caller.key not in seen:
                    seen.add(c.caller.key)
                    stack.append(c.caller.key)
        return seen

    def reachable(self, start):
        vis = {start}
        stack = [start]
        while stack:
            k = stack.pop()
            for ck, _c in self.fwd.get(k, []):
                if ck not in vis:
                    vis.add(ck)
                    stack.append(ck)
        return vis
import re

class Types:
    def __init__(self, root, defs, filesrc):
        self.filesrc = filesrc
        self.fields = {}   # Struct -> {field: Type}
        self.ret = {}      # (pkg, fn short or Type.fn) -> Type
        for rel, src in filesrc.items():
            for m in re.finditer(r'\bstruct\s+([A-Z][A-Za-z0-9_]*)\s*\{', src):
                name = m.group(1)
                i = m.end(); depth = 1
                while i < len(src) and depth:
                    if src[i] == '{': depth += 1
                    elif src[i] == '}': depth -= 1
                    i += 1
                body = src[m.end():i-1]
                fl = {}
                for fm in re.finditer(r'(?:pub\s+|priv\s+)?([a-z_][A-Za-z0-9_]*)\s*:\s*([^,\n]+)', body):
                    fl[fm.group(1)] = self.norm(fm.group(2))
                self.fields[name] = fl
        for d in defs:
            if d.kind != 'fn': continue
            lines = filesrc[d.path].split('\n')
            txt = ' '.join(lines[d.line-1:d.line+3])
            m = re.search(r'\)\s*->\s*([^{\n]+?)(?:\s+needs|\s+fails|\s*\{|$)', txt)
            if m:
                self.ret[(d.pkg, d.name)] = self.norm(m.group(1))

    @staticmethod
    def norm(t):
        t = t.strip()
        t = t.split('<')[0].strip()
        parts = re.findall(r'[A-Za-z_][A-Za-z0-9_]*', t)
        return parts[-1] if parts else None

    def fn_text(self, d):
        return '\n'.join(self.filesrc[d.path].split('\n')[d.line-1:])

    def var_type(self, d, var, upto_line, PT):
        pt = PT.get(d.key, {})
        found = pt.get(var)
        lines = self.filesrc[d.path].split('\n')
        for ln in lines[d.line-1:upto_line]:
            # let x = ...
            m = re.search(r'\blet\s+(?:mut\s+)?' + re.escape(var) + r'\s*(?::\s*([^=]+?))?\s*=\s*(.+)', ln)
            if m:
                if m.group(1):
                    found = self.norm(m.group(1)); continue
                t = self.expr_type(d, m.group(2), PT, ln)
                if t: found = t
                continue
            # tuple let
            m = re.search(r'\blet\s+\(([^)]*)\)\s*=\s*\((.*)\)', ln)
            if m:
                names = [x.strip().replace('mut ', '') for x in m.group(1).split(',')]
                if var in names:
                    vals = self.split_top(m.group(2))
                    idx = names.index(var)
                    if idx < len(vals):
                        t = self.expr_type(d, vals[idx], PT, ln)
                        if t: found = t
        return found

    @staticmethod
    def split_top(s):
        out=[]; depth=0; cur=''
        for ch in s:
            if ch in '([{': depth+=1
            elif ch in ')]}': depth-=1
            if ch==',' and depth==0: out.append(cur); cur=''
            else: cur+=ch
        out.append(cur)
        return out

    def expr_type(self, d, e, PT, ln):
        e = e.strip()
        m = re.match(r'(?:([a-z_][A-Za-z0-9_]*)\.)?([A-Z][A-Za-z0-9_]*)\s*(?:\{|\.new\b)', e)
        if m:
            t = m.group(2)
            # field access after: Type.new(...).field
            fm = re.search(r'\)\s*\.([a-z_][A-Za-z0-9_]*)', e)
            if fm and t in self.fields and fm.group(1) in self.fields[t]:
                return self.fields[t][fm.group(1)]
            return t
        m = re.match(r'([a-z_][A-Za-z0-9_]*)\s*\(', e)
        if m:
            t = self.ret.get((d.pkg, m.group(1)))
            if t: return t
        m = re.match(r'([a-z_][A-Za-z0-9_]*)\.([a-z_][A-Za-z0-9_]*)\s*\(', e)
        if m:
            return None
        return None

import re

class RuntimeCheck:
    """Which listed tests can actually run the target, judged from branches and inputs.

    A test is counted as running the target when at least one call path from the test
    to the target is not blocked by a branch that the test's own inputs never take.
    The branches understood here are:
      - if X.op == "LIT" { ... call } and LIT => { ... call } inside a dispatcher
      - match arm LIT => { ... call }
      - if path.len() > 0 { ... event(3, ...) } in the web test helper opened
    Anything this analysis cannot decide is reported as unknown, and an unknown test
    is counted as possibly running, so the result is an upper bound.
    """

    def __init__(self, model):
        self.m = model

    def _lines(self, d):
        return self.m.filesrc[d.path].split("\n")

    def _loop_values(self, owner, var, line):
        lines = self._lines(owner)
        for ln in reversed(lines[owner.line - 1:line]):
            found = None
            for mv in re.finditer(r"\bfor\s+(\([^)]*\)|[a-z_][A-Za-z0-9_]*)\s+in\s+\[", ln):
                names0 = re.findall(r"[a-z_][A-Za-z0-9_]*", mv.group(1))
                if var in names0:
                    found = mv
            if not found:
                continue
            names = re.findall(r"[a-z_][A-Za-z0-9_]*", found.group(1))
            idx = names.index(var)
            start = found.end(); depth = 1; k = start
            while k < len(ln) and depth:
                if ln[k] == "[": depth += 1
                elif ln[k] == "]": depth -= 1
                k += 1
            items = ln[start:k - 1]
            if len(names) == 1:
                return re.findall(r'"((?:[^"\\]|\\.)*)"', items)
            vals = []
            for t in re.findall(r"\(([^()]*)\)", items):
                parts = [p.strip() for p in t.split(",")]
                if idx < len(parts) and parts[idx].startswith('"'):
                    vals.append(parts[idx].strip('"'))
                else:
                    return None
            return vals
        return None

    def _value_of(self, arg, owner, line, reach, depth=0):
        a = [t for t in arg if not (t.kind == "id" and t.val == "mut")]
        if len(a) == 1 and a[0].kind in ("str", "num"):
            return {a[0].val}, []
        var = None
        if len(a) >= 1 and a[0].kind == "id" and (len(a) == 1 or (len(a) >= 3 and a[1].val == "." and a[2].val == "clone")):
            var = a[0].val
        if var is None:
            return set(), ["expression " + " ".join(t.val for t in a)[:60]]
        lv = self._loop_values(owner, var, line)
        if lv is not None:
            return set(lv), []
        if var in owner.params and depth < 6:
            idx = owner.params.index(var)
            vals, unk = set(), []
            callers = [cc for cc in self.m.rev.get(owner.key, []) if cc.caller.key in reach]
            if not callers:
                return set(), [f"{owner.name}.{var} has no caller in reach"]
            for cc in callers:
                off = len(owner.params) - len(cc.args)
                idx2 = idx - off if off in (0, 1) else idx
                if 0 <= idx2 < len(cc.args):
                    v, u = self._value_of(cc.args[idx2], cc.caller, cc.line, reach, depth + 1)
                    vals |= v; unk += u
                else:
                    unk.append("missing argument")
            return vals, unk
        return set(), [f"{owner.name}: {var} unresolved"]

    @staticmethod
    def _struct_op(call):
        for a in call.args:
            for i in range(len(a) - 3):
                if a[i].kind == "id" and a[i].val == "Ask" and a[i + 1].val == "{":
                    j = i + 2
                    while j < len(a) - 1 and a[j].val != "}":
                        if a[j].kind == "id" and a[j].val == "op" and a[j + 1].val == ":":
                            k = j + 2; depth = 0; seg = []
                            while k < len(a):
                                t = a[k]
                                if t.val in "([{": depth += 1
                                if t.val in ")]}":
                                    if depth == 0: break
                                    depth -= 1
                                if t.val == "," and depth == 0: break
                                seg.append(t); k += 1
                            return seg
                        j += 1
        return None

    def ops_sent(self, test):
        reach = self.m.reachable(test.key)
        ops, unk = set(), []
        for k in reach:
            for ck, c in self.m.fwd.get(k, []):
                callee = self.m.bykey[ck]
                if callee.name == "answer" and callee.path == "heart/answer.blood":
                    seg = self._struct_op(c)
                    owner = self.m.bykey[k]
                    if seg is None:
                        var = c.args[2][0].val if len(c.args) > 2 and c.args[2] and c.args[2][0].kind == "id" else None
                        got = None
                        if var:
                            lines = self._lines(owner)
                            for ln in reversed(lines[owner.line - 1:c.line]):
                                mm = re.search(r"\blet\s+(?:mut\s+)?" + re.escape(var) + r"\s*=\s*Ask\s*\{[^}]*\bop\s*:\s*\"([^\"]*)\"", ln)
                                if mm:
                                    got = mm.group(1); break
                        if got is None:
                            unk.append(f"{owner.name} passes an Ask without a known op at {c.line}")
                        else:
                            ops.add(got)
                        continue
                    v, u = self._value_of(seg, owner, c.line, reach)
                    ops |= v; unk += u
        return ops, unk

    def kinds_sent(self, test):
        reach = self.m.reachable(test.key)
        kinds, unk = set(), []
        for k in reach:
            for ck, c in self.m.fwd.get(k, []):
                callee = self.m.bykey[ck]
                if callee.name != "Session.event" or callee.path != "web/web.blood":
                    continue
                owner = self.m.bykey[k]
                off = len(callee.params) - len(c.args)
                idx = callee.params.index("kind") - off
                if not (0 <= idx < len(c.args)):
                    unk.append("event kind argument missing"); continue
                a = c.args[idx]
                if len(a) == 1 and a[0].kind == "num":
                    kind = a[0].val
                    if kind == "3" and owner.name == "opened":
                        callers = [cc for cc in self.m.rev.get(owner.key, []) if cc.caller.key in reach]
                        for cc in callers:
                            pa = cc.args[1] if len(cc.args) > 1 else []
                            if len(pa) == 1 and pa[0].kind == "str":
                                if pa[0].val != "":
                                    kinds.add("3")
                            elif len(pa) == 1 and pa[0].kind == "id":
                                verdict = self._path_nonempty(cc.caller, pa[0].val, cc.line)
                                if verdict is True:
                                    kinds.add("3")
                                elif verdict is None:
                                    unk.append("opened path unknown")
                            else:
                                unk.append("opened argument unknown")
                    else:
                        kinds.add(kind)
                elif len(a) == 1 and a[0].kind == "id" and a[0].val in owner.params and owner.exported_wasm:
                    # exported to JavaScript: the browser decides the kind
                    unk.append(f"{owner.name} receives its kind from JavaScript")
                else:
                    unk.append(f"{owner.name} passes a kind that is not a literal")
        return kinds, unk

    def _path_nonempty(self, caller, var, line):
        lines = self._lines(caller)
        listname = var
        for ln in lines[caller.line - 1:line]:
            mm = re.search(r"\bfor\s+" + re.escape(var) + r"\s+in\s+(\w+)", ln)
            if mm:
                listname = mm.group(1)
        lits = None
        for ln in lines[caller.line - 1:line]:
            mm = re.search(r"\blet\s+" + re.escape(listname) + r"\s*:\s*Vec<str>\s*=\s*\[(.*)\]", ln)
            if mm:
                lits = re.findall(r'"([^"]*)"', mm.group(1))
        if lits is None:
            return None
        for ln in lines[caller.line - 1:line]:
            if re.search(r"\b" + re.escape(listname) + r"\.push\(", ln):
                lits.append("<pushed>")
        if not lits:
            return None
        if any(x != "" for x in lits):
            return True
        return False

    def paths(self, test, target_keys, limit=14):
        out = []
        def dfs(k, path, guards):
            if len(path) > limit:
                return
            for ck, c in self.m.fwd.get(k, []):
                if ck in path:
                    continue
                g = guards + [(c.guard, c, self.m.bykey[k])] if c.guard else guards
                if ck in target_keys:
                    out.append(g)
                else:
                    dfs(ck, path + [ck], g)
        dfs(test.key, [test.key], [])
        return out

    def classify(self, test, target):
        """Return ('runs'|'not run'|'unknown', reason)."""
        targets = {d.key for d in self.m.find(target)}
        paths = self.paths(test, targets)
        if not paths:
            return "not run", "no call path"
        ops = kinds = None
        unknown = False
        reasons = set()
        for guards in paths:
            blocked = False
            for guard, c, owner in guards:
                if guard[0] == "if" and guard[1] == (("id", "a"), ("punct", "."), ("id", "op")):
                    if ops is None:
                        ops = self.ops_sent(test)
                    if guard[2] in ops[0]:
                        continue
                    if ops[1]:
                        unknown = True
                    blocked = True
                    reasons.add(f'only through a.op == "{guard[2]}" in {owner.name} ({owner.path}:{c.line})')
                elif guard[0] == "match" and c.name == "visit" and owner.name == "Session.event":
                    if kinds is None:
                        kinds = self.kinds_sent(test)
                    if guard[1] in kinds[0]:
                        continue
                    if kinds[1]:
                        unknown = True
                    blocked = True
                    reasons.add(f"only through event kind {guard[1]} in Session.event ({owner.path}:{c.line})")
            if not blocked:
                return "runs", "a call path with no branch the test's inputs skip"
        if unknown:
            return "unknown", "; ".join(sorted(reasons))
        return "not run", "; ".join(sorted(reasons))
