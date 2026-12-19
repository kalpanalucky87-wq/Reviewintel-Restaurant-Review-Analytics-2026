/**
 * Frontend-only login & backend troubleshooting diagnostics for Kalpana.
 * Works completely offline from the backend so Kalpana can help on the login page
 * even when the backend server is down.
 *
 * Security: Never expose passwords, API keys, tokens, or internal server details.
 */

import { API_BASE } from '../api/client';

export const LOGIN_HELP_QUESTIONS = [
  {
    id: 'backend_down',
    label: 'Why is the backend not working?',
    labelKn: 'ಬ್ಯಾಕೆಂಡ್ ಏಕೆ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ?',
  },
  {
    id: 'port_busy',
    label: 'Is port 8000 busy?',
    labelKn: 'ಪೋರ್ಟ್ 8000 ಬ್ಯುಸಿಯಾಗಿದೆಯೇ?',
  },
  {
    id: 'database_down',
    label: 'Database not running?',
    labelKn: 'ಡೇಟಾಬೇಸ್ ಚಾಲನೆಯಲ್ಲಿಲ್ಲವೇ?',
  },
  {
    id: 'email_exists',
    label: 'Email already registered?',
    labelKn: 'ಇಮೇಲ್ ಈಗಾಗಲೇ ನೋಂದಾಯಿಸಲಾಗಿದೆಯೇ?',
  },
  {
    id: 'wrong_password',
    label: 'Wrong password or login failed?',
    labelKn: 'ತಪ್ಪಾದ ಪಾಸ್‌ವರ್ಡ್ ಅಥವಾ ಲಾಗಿನ್ ವಿಫಲವಾಯಿತೇ?',
  },
];

/**
 * Safely probe the backend health endpoint (/api/health -> /health).
 * Never returns or exposes internal error messages, keys, or server details.
 */
export async function checkBackendHealth(timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE}/api/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || !contentType.includes('application/json')) {
      return {
        reachable: false,
        healthy: false,
        dbConnected: false,
      };
    }

    const data = await response.json().catch(() => null);
    if (!data || typeof data !== 'object') {
      return {
        reachable: false,
        healthy: false,
        dbConnected: false,
      };
    }

    const dbConnected = data.database === 'connected';
    const healthy = data.status === 'ok' && dbConnected;

    return {
      reachable: true,
      healthy,
      dbConnected,
    };
  } catch {
    return {
      reachable: false,
      healthy: false,
      dbConnected: false,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Match a typed or spoken login/backend troubleshooting question.
 * Returns an intent id ('backend_down' | 'port_busy' | 'database_down' | 'email_exists' | 'wrong_password') or null.
 */
export function matchLoginTroubleshootIntent(rawText) {
  const q = (rawText || '').toLowerCase().trim();
  if (!q) return null;

  if (
    /port\s*8000|port\s*busy|already in use|port\s*in\s*use|port\s*conflict|ಪೋರ್ಟ್/.test(q)
  ) {
    return 'port_busy';
  }

  if (
    /database|sqlite|postgres|\bdb\b|disconnected|degraded|ಡೇಟಾಬೇಸ್/.test(q)
  ) {
    return 'database_down';
  }

  if (
    /already registered|already exists|email taken|duplicate email|can'?t register|cannot register|signup failed|sign up failed|creating account|ನೋಂದಾಯಿಸಲಾಗಿದೆಯೇ|ಇಮೇಲ್/.test(q)
  ) {
    return 'email_exists';
  }

  if (
    /wrong password|incorrect password|invalid password|invalid credentials|forgot password|wrong email|login failed|can'?t sign in|cannot sign in|ಪಾಸ್‌ವರ್ಡ್|ಲಾಗಿನ್ ವಿಫಲ/.test(q)
  ) {
    return 'wrong_password';
  }

  if (
    /backend|server|health|not working|down|unreachable|econnrefused|not starting|not started|not running|can'?t connect|cannot connect|connection|ಬ್ಯಾಕೆಂಡ್|ಸರ್ವರ್/.test(q)
  ) {
    return 'backend_down';
  }

  return null;
}

function formatHealthLine(health, lang = 'en') {
  if (lang === 'kn') {
    if (!health.reachable) {
      return 'ಆರೋಗ್ಯ ತಪಾಸಣೆ (/health): ಬ್ಯಾಕೆಂಡ್ ಪ್ರಸ್ತುತ ತಲುಪಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ.';
    }
    if (health.healthy) {
      return 'ಆರೋಗ್ಯ ತಪಾಸಣೆ (/health): ಬ್ಯಾಕೆಂಡ್ ಮತ್ತು ಡೇಟಾಬೇಸ್ ತಲುಪಬಹುದಾಗಿದೆ ಮತ್ತು ಸಾಮಾನ್ಯವಾಗಿವೆ.';
    }
    return 'ಆರೋಗ್ಯ ತಪಾಸಣೆ (/health): ಬ್ಯಾಕೆಂಡ್ ತಲುಪಬಹುದಾಗಿದೆ, ಆದರೆ ಡೇಟಾಬೇಸ್ ಸಂಪರ್ಕಗೊಂಡಿಲ್ಲ.';
  }

  if (!health.reachable) {
    return 'Health check (/health): The backend is currently unreachable.';
  }
  if (health.healthy) {
    return 'Health check (/health): The backend is reachable and healthy.';
  }
  return 'Health check (/health): The backend is reachable, but the database is not connected.';
}

/**
 * Build a frontend-stored troubleshooting answer after checking /health.
 * Always states whether the backend is reachable, uses "likely" when unsure,
 * and never exposes passwords, keys, or internal server details.
 */
export async function getLoginTroubleshootAnswer(rawText, lang = 'en') {
  const intent = matchLoginTroubleshootIntent(rawText) || 'backend_down';
  const health = await checkBackendHealth();
  const healthLine = formatHealthLine(health, lang);

  if (lang === 'kn') {
    switch (intent) {
      case 'port_busy':
        return {
          text: [
            healthLine,
            '',
            'ಸಂಭವನೀಯ ಕಾರಣ: ಪೋರ್ಟ್ 8000 ಈಗಾಗಲೇ ಬೇರೆ ಪ್ರೋಗ್ರಾಂನಿಂದ ಬಳಸಲ್ಪಡುತ್ತಿದೆ ಅಥವಾ ಬ್ಯಾಕೆಂಡ್ ಇನ್ನೂ ಪ್ರಾರಂಭವಾಗಿಲ್ಲ.',
            'ಪರಿಹಾರ: ಪೋರ್ಟ್ 8000 ಬಳಸುತ್ತಿರುವ ಹಳೆಯ ಪ್ರಕ್ರಿಯೆಯನ್ನು ನಿಲ್ಲಿಸಿ, ನಂತರ ಬ್ಯಾಕೆಂಡ್ ಅನ್ನು ಮತ್ತೆ ಪ್ರಾರಂಭಿಸಿ ಪುಟವನ್ನು ರಿಫ್ರೆಶ್ ಮಾಡಿ.',
          ].join('\n'),
          spokenSummary: health.reachable
            ? 'ಬ್ಯಾಕೆಂಡ್ ತಲುಪಬಹುದಾಗಿದೆ. ಪೋರ್ಟ್ 8000 ಬ್ಯುಸಿಯಾಗಿದ್ದರೆ, ಹಳೆಯ ಪ್ರಕ್ರಿಯೆಯನ್ನು ನಿಲ್ಲಿಸಿ ಬ್ಯಾಕೆಂಡ್ ಮರುಪ್ರಾರಂಭಿಸಿ.'
            : 'ಬ್ಯಾಕೆಂಡ್ ತಲುಪಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ. ಪೋರ್ಟ್ 8000 ಬ್ಯುಸಿಯಾಗಿರಬಹುದು ಅಥವಾ ಬ್ಯಾಕೆಂಡ್ ಪ್ರಾರಂಭವಾಗಿಲ್ಲ. ಹಳೆಯ ಪ್ರಕ್ರಿಯೆಯನ್ನು ನಿಲ್ಲಿಸಿ ಬ್ಯಾಕೆಂಡ್ ಪ್ರಾರಂಭಿಸಿ.',
        };

      case 'database_down':
        return {
          text: [
            healthLine,
            '',
            health.reachable && !health.dbConnected
              ? 'ಸಂಭವನೀಯ ಕಾರಣ: ಬ್ಯಾಕೆಂಡ್ ಚಾಲನೆಯಲ್ಲಿದೆ, ಆದರೆ ಡೇಟಾಬೇಸ್ ಸೇವೆ ಚಾಲನೆಯಲ್ಲಿಲ್ಲ ಅಥವಾ ಸಂಪರ್ಕ ಕಡಿತಗೊಂಡಿದೆ.'
              : 'ಸಂಭವನೀಯ ಕಾರಣ: ಡೇಟಾಬೇಸ್ ಅಥವಾ ಬ್ಯಾಕೆಂಡ್ ಸೇವೆ ಇನ್ನೂ ಚಾಲನೆಯಲ್ಲಿಲ್ಲ.',
            'ಪರಿಹಾರ: ಡೇಟಾಬೇಸ್ ಸೇವೆ ಚಾಲನೆಯಲ್ಲಿದೆ ಎಂದು ಖಚಿತಪಡಿಸಿಕೊಂಡು ಪುಟವನ್ನು ರಿಫ್ರೆಶ್ ಮಾಡಿ.',
          ].join('\n'),
          spokenSummary: health.dbConnected
            ? 'ಬ್ಯಾಕೆಂಡ್ ಮತ್ತು ಡೇಟಾಬೇಸ್ ಎರಡೂ ಸಂಪರ್ಕಗೊಂಡಿವೆ.'
            : 'ಡೇಟಾಬೇಸ್ ಸೇವೆ ಚಾಲನೆಯಲ್ಲಿಲ್ಲದಿರಬಹುದು. ದಯವಿಟ್ಟು ಡೇಟಾಬೇಸ್ ಪ್ರಾರಂಭಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
        };

      case 'email_exists':
        return {
          text: [
            healthLine,
            '',
            'ಸಂಭವನೀಯ ಕಾರಣ: ಈ ಇಮೇಲ್ ವಿಳಾಸದಿಂದ ಈಗಾಗಲೇ ಖಾತೆ ನೋಂದಾಯಿಸಲ್ಪಟ್ಟಿದೆ.',
            'ಪರಿಹಾರ: ಸೈನ್ ಇನ್ (Sign In) ಟ್ಯಾಬ್‌ಗೆ ಬದಲಾಯಿಸಿ ಲಾಗಿನ್ ಮಾಡಿ, ಅಥವಾ ಬೇರೆ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ಬಳಸಿ ನೋಂದಾಯಿಸಿ.',
          ].join('\n'),
          spokenSummary:
            'ಈ ಇಮೇಲ್ ಈಗಾಗಲೇ ನೋಂದಾಯಿಸಲ್ಪಟ್ಟಿರಬಹುದು. ದಯವಿಟ್ಟು ಸೈನ್ ಇನ್ ಮಾಡಿ ಅಥವಾ ಬೇರೆ ಇಮೇಲ್ ಬಳಸಿ.',
        };

      case 'wrong_password':
        return {
          text: [
            healthLine,
            '',
            'ಸಂಭವನೀಯ ಕಾರಣ: ನಮೂದಿಸಿದ ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿರಬಹುದು, ಅಥವಾ ಈ ಖಾತೆ ಇನ್ನೂ ನೋಂದಾಯಿಸಲ್ಪಟ್ಟಿಲ್ಲ.',
            'ಪರಿಹಾರ: ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್‌ನಲ್ಲಿ ಟೈಪಿಂಗ್ ತಪ್ಪುಗಳು ಅಥವಾ ಕ್ಯಾಪ್ಸ್ ಲಾಕ್ ಪರಿಶೀಲಿಸಿ, ಅಥವಾ ಹೊಸ ಖಾತೆ ರಚಿಸಿ.',
          ].join('\n'),
          spokenSummary:
            'ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿರಬಹುದು. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪರಿಶೀಲಿಸಿ ಅಥವಾ ಹೊಸ ಖಾತೆ ರಚಿಸಿ.',
        };

      case 'backend_down':
      default:
        return {
          text: [
            healthLine,
            '',
            health.reachable && health.healthy
              ? 'ಬ್ಯಾಕೆಂಡ್ ಸೇವೆ ಈಗ ಚಾಲನೆಯಲ್ಲಿದೆ. ಇನ್ನೂ ಲಾಗಿನ್ ಆಗದಿದ್ದರೆ, ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಪರಿಶೀಲಿಸಿ.'
              : 'ಸಂಭವನೀಯ ಕಾರಣಗಳು:\n• ಬ್ಯಾಕೆಂಡ್ ಸರ್ವರ್ ಇನ್ನೂ ಪ್ರಾರಂಭವಾಗಿಲ್ಲ.\n• ಪೋರ್ಟ್ 8000 ಬೇರೆ ಪ್ರೋಗ್ರಾಂನಿಂದ ಬ್ಯುಸಿಯಾಗಿದೆ.\n• ಡೇಟಾಬೇಸ್ ಸೇವೆ ಚಾಲನೆಯಲ್ಲಿಲ್ಲ.',
            'ಪರಿಹಾರ: ಬ್ಯಾಕೆಂಡ್ ಮತ್ತು ಡೇಟಾಬೇಸ್ ಚಾಲನೆಯಲ್ಲಿರುವುದನ್ನು ಖಚಿತಪಡಿಸಿ (ಪೋರ್ಟ್ 8000 ಮುಕ್ತವಾಗಿರಬೇಕು), ನಂತರ ಪುಟವನ್ನು ರಿಫ್ರೆಶ್ ಮಾಡಿ.',
          ].join('\n'),
          spokenSummary: health.healthy
            ? 'ಬ್ಯಾಕೆಂಡ್ ಈಗ ತಲುಪಬಹುದಾಗಿದೆ ಮತ್ತು ಸಾಮಾನ್ಯವಾಗಿದೆ.'
            : 'ಬ್ಯಾಕೆಂಡ್ ತಲುಪಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ. ಬ್ಯಾಕೆಂಡ್ ಪ್ರಾರಂಭವಾಗಿಲ್ಲದಿರಬಹುದು, ಪೋರ್ಟ್ 8000 ಬ್ಯುಸಿಯಾಗಿರಬಹುದು, ಅಥವಾ ಡೇಟಾಬೇಸ್ ಚಾಲನೆಯಲ್ಲಿಲ್ಲದಿರಬಹುದು.',
        };
    }
  }

  switch (intent) {
    case 'port_busy':
      return {
        text: [
          healthLine,
          '',
          health.reachable
            ? 'The backend is responding right now. If you previously saw a port conflict, another process may have briefly held port 8000.'
            : 'Likely cause: Another process is already using port 8000, or the backend has not started yet.',
          'Fix: Stop any other app using port 8000, start the backend server on port 8000, and refresh this page.',
        ].join('\n'),
        spokenSummary: health.reachable
          ? 'The backend is currently reachable. If port 8000 was busy earlier, stopping the conflicting process and restarting resolves it.'
          : 'The backend is unreachable. Port 8000 is likely busy with another process, or the backend is not started. Free port 8000 and restart the backend.',
      };

    case 'database_down':
      return {
        text: [
          healthLine,
          '',
          health.reachable && health.dbConnected
            ? 'Both the backend and database appear to be connected right now.'
            : health.reachable && !health.dbConnected
              ? 'Likely cause: The backend is running, but the database is not running or cannot be reached.'
              : 'Likely cause: Either the backend is not started or the database service is not running.',
          'Fix: Make sure the database service is running and the backend is started, then refresh and try again.',
        ].join('\n'),
        spokenSummary: health.dbConnected
          ? 'The backend is reachable and the database is connected.'
          : 'The database is likely not running or the backend is unreachable. Start the database and backend, then retry.',
      };

    case 'email_exists':
      return {
        text: [
          healthLine,
          '',
          'Likely cause: An account with this email address is already registered.',
          'Fix: Switch to the Sign In tab and log in with this email, or use a different email address to create a new account.',
        ].join('\n'),
        spokenSummary:
          'That email is likely already registered. Try signing in with it, or use a different email address.',
      };

    case 'wrong_password':
      return {
        text: [
          healthLine,
          '',
          'Likely cause: The email or password does not match an existing account (or Caps Lock is on).',
          'Fix: Double-check your email and password for typos, or switch to Create Account if you have not registered yet.',
        ].join('\n'),
        spokenSummary:
          'The email or password is likely incorrect. Check for typos or Caps Lock, or register a new account if needed.',
      };

    case 'backend_down':
    default:
      if (health.healthy) {
        return {
          text: [
            healthLine,
            '',
            'The backend is reachable right now. If login or sign-up still fails, the likely cause is an already-registered email or an incorrect password.',
            'Fix: Check your email and password, or refresh the page and try again.',
          ].join('\n'),
          spokenSummary:
            'The backend is reachable and healthy right now. If sign-in still fails, check your email or password.',
        };
      }
      if (health.reachable && !health.dbConnected) {
        return {
          text: [
            healthLine,
            '',
            'Likely cause: The backend is running, but the database is not running or is disconnected.',
            'Fix: Start the database service and try signing in again.',
          ].join('\n'),
          spokenSummary:
            'The backend is reachable, but the database is likely not running. Start the database and try again.',
        };
      }
      return {
        text: [
          healthLine,
          '',
          'Likely causes:\n• The backend server has not been started yet.\n• Port 8000 is busy with another application.\n• The database service is not running.',
          'Fix: Start the backend on port 8000 (freeing port 8000 if another process is using it) and make sure the database is running, then refresh this page.',
        ].join('\n'),
        spokenSummary:
          'The backend is currently unreachable. It is likely not started yet, port 8000 is busy, or the database is not running.',
      };
  }
}
