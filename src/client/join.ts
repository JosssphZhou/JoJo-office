import { tr, trf } from './i18n';
export {}; // a module, so its names don't clash with the other pages' scripts

// An invite link, /join#<token>: make your own account, then walk in. The token rides in the
// fragment, so it never reaches a server log or a Referer header.
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const token = location.hash.slice(1);
const form = $<HTMLFormElement>('form');
const name = $<HTMLInputElement>('name');
const password = $<HTMLInputElement>('password');
const again = $<HTMLInputElement>('again');
const submit = $<HTMLButtonElement>('submit');
const error = $('error');

function fail(msg: string) {
  $('sub').textContent = '';
  form.hidden = true;
  error.textContent = tr(msg);
  $('login').hidden = false;
}

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; body: any }> {
  const res = await fetch('/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, ...body }) });
  return { ok: res.ok, body: await res.json().catch(() => ({})) };
}

async function peek() {
  if (!token) return fail(tr("This link is missing its invite code. Ask whoever sent it for the whole link."));
  try {
    const r = await post({ peek: true });
    if (!r.ok) return fail(r.body.error ?? tr("This invite link does not work."));
    const { name: invited, role, by, project } = r.body as { name?: string; role: string; by: string; project: string };
    $('title').textContent = trf("Join the {0} office", project);
    const sub = $('sub');
    sub.replaceChildren(trf("{0} invited you{1}", by, role === 'admin' ? tr(" as an ") : '. '));
    if (role === 'admin') {
      const pill = document.createElement('span');
      pill.className = 'role';
      pill.textContent = tr('Admin');
      sub.append(pill, '.');
    }
    sub.append(tr(" Make your own account to come in."));
    if (invited) {
      name.value = invited;
      name.readOnly = true;
      name.title = tr("The name you were invited under");
    }
    form.hidden = false;
    (invited ? password : name).focus();
  } catch {
    fail(tr("Server unreachable."));
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  error.textContent = '';
  if (password.value !== again.value) {
    error.textContent = tr("Those passwords don't match");
    again.select();
    return;
  }
  submit.disabled = true;
  try {
    const r = await post({ name: name.value.trim(), password: password.value });
    if (!r.ok) {
      error.textContent = tr(r.body.error ?? tr("Could not make your account"));
      return;
    }
    try {
      localStorage.setItem('agent-office.login-name', r.body.name);
    } catch {
      // storage blocked
    }
    location.replace('/');
  } catch {
    error.textContent = tr("Server unreachable");
  } finally {
    submit.disabled = false;
  }
});

void peek();
