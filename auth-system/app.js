/* ============================================================
   NEXUS Authentication System — app.js
   ============================================================ */

// ─── Simulated user database (localStorage backed) ─────────
const DB_KEY = 'nexus_users';
function getUsers() {
  try { return JSON.parse(localStorage.getItem(DB_KEY)) || []; }
  catch { return []; }
}
function saveUsers(users) { localStorage.setItem(DB_KEY, JSON.stringify(users)); }

// Demo user so login works out of the box
(function seedDemo() {
  const users = getUsers();
  if (!users.find(u => u.email === 'demo@nexus.io')) {
    users.push({ email: 'demo@nexus.io', password: 'Demo@1234', firstName: 'Demo', lastName: 'User' });
    saveUsers(users);
  }
})();

// ─── State ──────────────────────────────────────────────────
let currentOTP = '';
let otpCountdownTimer = null;
let pendingEmail = '';

// ─── Screen navigation ──────────────────────────────────────
function goTo(targetId) {
  const current = document.querySelector('.screen.active');
  const target  = document.getElementById(targetId);
  if (!target || current === target) return;

  current.classList.add('exit');
  current.addEventListener('animationend', () => {
    current.classList.remove('active', 'exit');
  }, { once: true });

  setTimeout(() => {
    target.classList.add('active');
  }, 200);
}

// ─── Toast ──────────────────────────────────────────────────
function showToast(message, type = 'info', duration = 3500) {
  const container = document.getElementById('toast-container');
  const icons = { success: '✓', error: '✕', info: 'ℹ' };
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `<span>${icons[type]}</span><span>${message}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('hiding');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  }, duration);
}

// ─── Validation helpers ─────────────────────────────────────
function showError(id, msg) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('show', !!msg);
  const input = el.closest('.field-group')?.querySelector('.field-input');
  if (input) {
    input.classList.toggle('error', !!msg);
    input.classList.toggle('valid', !msg && input.value.length > 0);
  }
}
function clearError(id) { showError(id, ''); }

function isValidEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()); }
function isStrongPass(p) { return p.length >= 8 && /[A-Z]/.test(p) && /[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p); }

// ─── Password strength ──────────────────────────────────────
function evalStrength(pass) {
  let score = 0;
  if (pass.length >= 8) score++;
  if (/[A-Z]/.test(pass)) score++;
  if (/[0-9]/.test(pass)) score++;
  if (/[^A-Za-z0-9]/.test(pass)) score++;
  return score;
}

const strengthColors = ['', '#ff4d6d', '#fbbf24', '#34d399', '#6c63ff'];
const strengthLabels = ['', 'Weak', 'Fair', 'Good', 'Strong 🔒'];

document.getElementById('reg-pass')?.addEventListener('input', function () {
  const score = evalStrength(this.value);
  const segs  = document.querySelectorAll('.strength-seg');
  const label = document.getElementById('strength-label');
  segs.forEach((seg, i) => {
    seg.style.background = i < score ? (strengthColors[score] || '#6c63ff') : '';
  });
  label.textContent = this.value ? strengthLabels[score] : '';
  label.style.color = strengthColors[score] || '';
});

// ─── Password toggle ─────────────────────────────────────────
document.querySelectorAll('.toggle-pass').forEach(btn => {
  btn.addEventListener('click', function () {
    const input = document.getElementById(this.dataset.target);
    if (!input) return;
    const isPass = input.type === 'password';
    input.type = isPass ? 'text' : 'password';
    this.querySelector('.eye-icon').textContent = isPass ? '🙈' : '👁';
  });
});

// ─── Loading state helper ────────────────────────────────────
function setLoading(btnId, loading) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  const text   = btn.querySelector('.btn-text');
  const loader = btn.querySelector('.btn-loader');
  btn.disabled = loading;
  if (text)   text.style.opacity = loading ? '0' : '1';
  if (loader) loader.classList.toggle('hidden', !loading);
}

// ─── LOGIN ───────────────────────────────────────────────────
document.getElementById('login-form')?.addEventListener('submit', async function (e) {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const pass  = document.getElementById('login-pass').value;
  let valid = true;

  clearError('login-email-err');
  clearError('login-pass-err');

  if (!email)              { showError('login-email-err', 'Email is required'); valid = false; }
  else if (!isValidEmail(email)) { showError('login-email-err', 'Enter a valid email address'); valid = false; }

  if (!pass)  { showError('login-pass-err', 'Password is required'); valid = false; }
  if (!valid) return;

  setLoading('login-btn', true);
  await delay(1200);
  setLoading('login-btn', false);

  const users = getUsers();
  const user  = users.find(u => u.email.toLowerCase() === email.toLowerCase() && u.password === pass);

  if (!user) {
    showError('login-pass-err', 'Incorrect email or password');
    shakeField('login-pass');
    showToast('Invalid credentials. Try demo@nexus.io / Demo@1234', 'error');
    return;
  }

  // Trigger OTP verification
  pendingEmail = email;
  currentOTP   = generateOTP();
  console.log(`%c🔐 OTP: ${currentOTP}`, 'color:#a78bfa; font-size:18px; font-weight:bold;');
  showToast(`OTP sent! Check browser console for code.`, 'info', 5000);
  goTo('screen-otp');
  startOTPCountdown();
});

// ─── REGISTER ────────────────────────────────────────────────
document.getElementById('register-form')?.addEventListener('submit', async function (e) {
  e.preventDefault();
  const first   = document.getElementById('reg-first').value.trim();
  const last    = document.getElementById('reg-last').value.trim();
  const email   = document.getElementById('reg-email').value.trim();
  const pass    = document.getElementById('reg-pass').value;
  const confirm = document.getElementById('reg-confirm').value;
  const terms   = document.getElementById('agree-terms').checked;
  let valid = true;

  ['reg-first-err','reg-last-err','reg-email-err','reg-pass-err','reg-confirm-err','reg-terms-err'].forEach(clearError);

  if (!first)  { showError('reg-first-err', 'First name is required'); valid = false; }
  if (!last)   { showError('reg-last-err',  'Last name is required');  valid = false; }

  if (!email)              { showError('reg-email-err', 'Email is required'); valid = false; }
  else if (!isValidEmail(email)) { showError('reg-email-err', 'Enter a valid email address'); valid = false; }
  else {
    const exists = getUsers().find(u => u.email.toLowerCase() === email.toLowerCase());
    if (exists) { showError('reg-email-err', 'This email is already registered'); valid = false; }
  }

  if (!pass)  { showError('reg-pass-err', 'Password is required'); valid = false; }
  else if (!isStrongPass(pass)) { showError('reg-pass-err', 'Min 8 chars, 1 uppercase, 1 number, 1 symbol'); valid = false; }

  if (pass && confirm !== pass) { showError('reg-confirm-err', 'Passwords do not match'); valid = false; }
  if (!terms) { showError('reg-terms-err', 'You must accept the terms'); valid = false; }
  if (!valid) return;

  setLoading('register-btn', true);
  await delay(1400);
  setLoading('register-btn', false);

  const users = getUsers();
  users.push({ email, password: pass, firstName: first, lastName: last });
  saveUsers(users);

  pendingEmail = email;
  currentOTP   = generateOTP();
  console.log(`%c🔐 OTP: ${currentOTP}`, 'color:#a78bfa; font-size:18px; font-weight:bold;');
  document.getElementById('otp-desc').textContent = `A 6-digit code was sent to ${email}`;
  showToast(`Account created! Check console for your OTP.`, 'success', 5000);
  goTo('screen-otp');
  startOTPCountdown();
});

// ─── FORGOT PASSWORD ─────────────────────────────────────────
document.getElementById('forgot-form')?.addEventListener('submit', async function (e) {
  e.preventDefault();
  const email = document.getElementById('forgot-email').value.trim();
  clearError('forgot-email-err');

  if (!email)              { showError('forgot-email-err', 'Email is required'); return; }
  if (!isValidEmail(email)) { showError('forgot-email-err', 'Enter a valid email address'); return; }

  const btn = this.querySelector('.btn-primary');
  const id  = btn?.id || '';
  const btnEl = this.querySelector('.btn-primary');
  btnEl.disabled = true;
  btnEl.querySelector('.btn-text').style.opacity = '0';
  btnEl.querySelector('.btn-loader').classList.remove('hidden');

  await delay(1500);

  btnEl.disabled = false;
  btnEl.querySelector('.btn-text').style.opacity = '1';
  btnEl.querySelector('.btn-loader').classList.add('hidden');

  showToast(`Reset link sent to ${email} (simulated)`, 'success');
  await delay(1000);
  goTo('screen-login');
});

// ─── OTP ─────────────────────────────────────────────────────
function generateOTP() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// OTP cell keyboard navigation
document.querySelectorAll('.otp-cell').forEach((cell, i, cells) => {
  cell.addEventListener('input', function () {
    this.value = this.value.replace(/\D/g, '').slice(-1);
    if (this.value) {
      this.classList.add('filled');
      if (i < cells.length - 1) cells[i + 1].focus();
    } else {
      this.classList.remove('filled');
    }
  });
  cell.addEventListener('keydown', function (e) {
    if (e.key === 'Backspace' && !this.value && i > 0) {
      cells[i - 1].value = '';
      cells[i - 1].classList.remove('filled');
      cells[i - 1].focus();
    }
  });
  cell.addEventListener('paste', function (e) {
    e.preventDefault();
    const pasted = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 6);
    [...pasted].forEach((ch, idx) => {
      if (cells[idx]) { cells[idx].value = ch; cells[idx].classList.add('filled'); }
    });
    if (cells[Math.min(pasted.length, cells.length - 1)]) cells[Math.min(pasted.length, cells.length - 1)].focus();
  });
});

function getOTPValue() {
  return [...document.querySelectorAll('.otp-cell')].map(c => c.value).join('');
}

function verifyOTP() {
  const entered = getOTPValue();
  const errEl   = document.getElementById('otp-err');

  if (entered.length < 6) {
    errEl.textContent = 'Please fill all 6 digits';
    errEl.classList.add('show');
    return;
  }

  if (entered !== currentOTP) {
    errEl.textContent = 'Invalid code. Please try again.';
    errEl.classList.add('show');
    document.querySelectorAll('.otp-cell').forEach(c => {
      c.classList.add('shake');
      c.addEventListener('animationend', () => c.classList.remove('shake'), { once: true });
    });
    return;
  }

  errEl.classList.remove('show');
  showToast('Identity verified!', 'success');
  goTo('screen-success');
  startSuccessProgress();
}

function startOTPCountdown(seconds = 60) {
  const countdownEl = document.getElementById('otp-countdown');
  const resendBtn   = document.getElementById('resend-btn');
  resendBtn.disabled = true;
  resendBtn.style.opacity = '0.4';
  let s = seconds;
  clearInterval(otpCountdownTimer);
  otpCountdownTimer = setInterval(() => {
    countdownEl.textContent = `(${s}s)`;
    s--;
    if (s < 0) {
      clearInterval(otpCountdownTimer);
      countdownEl.textContent = '';
      resendBtn.disabled = false;
      resendBtn.style.opacity = '1';
    }
  }, 1000);
}

function resendOTP() {
  currentOTP = generateOTP();
  console.log(`%c🔐 New OTP: ${currentOTP}`, 'color:#a78bfa; font-size:18px; font-weight:bold;');
  showToast('New OTP generated — check console!', 'info');
  document.querySelectorAll('.otp-cell').forEach(c => { c.value = ''; c.classList.remove('filled'); });
  document.getElementById('otp-err').classList.remove('show');
  startOTPCountdown();
}

// ─── Success screen ──────────────────────────────────────────
function startSuccessProgress() {
  const fill = document.getElementById('progress-fill');
  requestAnimationFrame(() => { fill.style.width = '100%'; });
  setTimeout(() => {
    showToast('Redirecting to dashboard…', 'success');
    setTimeout(() => {
      // Reset everything back to login for demo
      document.querySelectorAll('.otp-cell').forEach(c => { c.value = ''; c.classList.remove('filled'); });
      document.getElementById('progress-fill').style.transition = 'none';
      document.getElementById('progress-fill').style.width = '0%';
      goTo('screen-login');
    }, 800);
  }, 3200);
}

// ─── Social login (simulated) ────────────────────────────────
function socialLogin(provider) {
  showToast(`Connecting to ${provider}… (simulated)`, 'info');
  setTimeout(() => {
    showToast(`${provider} auth successful!`, 'success');
    goTo('screen-success');
    startSuccessProgress();
  }, 1800);
}

// ─── Shake animation helper ──────────────────────────────────
function shakeField(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('shake');
  el.addEventListener('animationend', () => el.classList.remove('shake'), { once: true });
}

// ─── Utility ─────────────────────────────────────────────────
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

// ─── Animated canvas background ──────────────────────────────
(function initCanvas() {
  const canvas = document.getElementById('bg-canvas');
  const ctx    = canvas.getContext('2d');
  let W, H, particles;

  function resize() {
    W = canvas.width  = window.innerWidth;
    H = canvas.height = window.innerHeight;
    initParticles();
  }

  function initParticles() {
    particles = Array.from({ length: 60 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: Math.random() * 1.5 + 0.3,
      dx: (Math.random() - 0.5) * 0.3,
      dy: (Math.random() - 0.5) * 0.3,
      opacity: Math.random() * 0.5 + 0.1,
    }));
  }

  function drawOrb(x, y, radius, color) {
    const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  let t = 0;
  function loop() {
    ctx.clearRect(0, 0, W, H);
    t += 0.003;

    // Ambient orbs
    drawOrb(W * 0.2 + Math.sin(t) * 80, H * 0.3 + Math.cos(t * 0.7) * 60, 280, 'rgba(108,99,255,0.08)');
    drawOrb(W * 0.8 + Math.cos(t * 0.8) * 100, H * 0.7 + Math.sin(t * 1.1) * 70, 300, 'rgba(139,92,246,0.07)');
    drawOrb(W * 0.5 + Math.sin(t * 1.3) * 120, H * 0.8 + Math.cos(t * 0.5) * 50, 200, 'rgba(34,211,160,0.04)');

    // Particles
    particles.forEach(p => {
      p.x += p.dx; p.y += p.dy;
      if (p.x < 0) p.x = W;
      if (p.x > W) p.x = 0;
      if (p.y < 0) p.y = H;
      if (p.y > H) p.y = 0;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(167,139,250,${p.opacity})`;
      ctx.fill();
    });

    requestAnimationFrame(loop);
  }

  window.addEventListener('resize', resize);
  resize();
  loop();
})();

// ─── Real-time field validation ──────────────────────────────
document.getElementById('login-email')?.addEventListener('blur', function () {
  if (this.value && !isValidEmail(this.value)) showError('login-email-err', 'Enter a valid email address');
  else if (this.value) { clearError('login-email-err'); this.classList.add('valid'); }
});

document.getElementById('reg-email')?.addEventListener('blur', function () {
  if (this.value && !isValidEmail(this.value)) showError('reg-email-err', 'Enter a valid email address');
  else if (this.value) { clearError('reg-email-err'); this.classList.add('valid'); }
});

document.getElementById('reg-confirm')?.addEventListener('input', function () {
  const pass = document.getElementById('reg-pass').value;
  if (this.value && this.value !== pass) showError('reg-confirm-err', 'Passwords do not match');
  else clearError('reg-confirm-err');
});
