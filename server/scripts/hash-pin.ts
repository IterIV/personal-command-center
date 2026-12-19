import readline from 'node:readline';
import {
  hashPin,
  isValidSixDigitPin,
  parseAndValidatePinHash,
} from '../auth/pin.ts';

/**
 * Interactive admin CLI to generate an OWASP scrypt `APP_PIN_HASH` value
 * without passing the PIN via CLI arguments or persisting plaintext anywhere
 * (F06.2-A REV01 §1.1, §4).
 *
 * Usage:
 *   npm run auth:hash-pin
 */

async function readHiddenLine(promptText: string): Promise<string> {
  if (!process.stdin.isTTY) {
    // Non-TTY stdin support (e.g. piped input in a trusted admin shell)
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const firstLine = Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0] ?? '';
    return firstLine.trim();
  }

  return new Promise<string>((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    const mutableRl = rl as readline.Interface & {
      stdoutMuted?: boolean;
      _writeToOutput?: (str: string) => void;
    };

    const originalWrite = mutableRl._writeToOutput?.bind(mutableRl);
    mutableRl.stdoutMuted = true;
    mutableRl._writeToOutput = (str: string) => {
      if (mutableRl.stdoutMuted) {
        if (str.includes('\n') || str.includes('\r')) {
          process.stdout.write('\n');
        }
        return;
      }
      originalWrite?.(str);
    };

    process.stdout.write(promptText);
    rl.question('', (answer) => {
      mutableRl.stdoutMuted = false;
      rl.close();
      resolve(answer);
    });
    rl.on('error', reject);
  });
}

async function main(): Promise<void> {
  // Security guardrail: NEVER accept plaintext PIN via CLI arguments (shell history exposure)
  if (process.argv.slice(2).length > 0) {
    console.error(
      '[auth:hash-pin] Error: Do not pass the PIN as a command-line argument. Run `npm run auth:hash-pin` with no arguments and enter the 6-digit PIN interactively.',
    );
    process.exitCode = 1;
    return;
  }

  let pin: string;
  if (process.stdin.isTTY) {
    pin = await readHiddenLine('Enter new 6-digit PIN (leading zeros supported): ');
    if (!isValidSixDigitPin(pin)) {
      console.error('[auth:hash-pin] Error: PIN must be exactly 6 ASCII digits (0-9).');
      process.exitCode = 1;
      return;
    }

    const confirmPin = await readHiddenLine('Confirm 6-digit PIN: ');
    if (pin !== confirmPin) {
      console.error('[auth:hash-pin] Error: PIN confirmation does not match.');
      process.exitCode = 1;
      return;
    }
  } else {
    pin = await readHiddenLine('');
    if (!isValidSixDigitPin(pin)) {
      console.error('[auth:hash-pin] Error: PIN must be exactly 6 ASCII digits (0-9).');
      process.exitCode = 1;
      return;
    }
  }

  const startedAt = Date.now();
  const formattedHash = await hashPin(pin);
  const elapsedMs = Date.now() - startedAt;

  if (parseAndValidatePinHash(formattedHash) === null) {
    console.error('[auth:hash-pin] Error: Generated hash failed validator check.');
    process.exitCode = 1;
    return;
  }

  console.log('');
  console.log('[auth:hash-pin] Generated OWASP scrypt hash successfully.');
  console.log(`[auth:hash-pin] KDF duration: ${elapsedMs} ms`);
  console.log('[auth:hash-pin] Copy the value below directly into Secrets (APP_PIN_HASH).');
  console.log('[auth:hash-pin] Do NOT share in chat, commit to Git, or screenshot:');
  console.log('');
  console.log(`APP_PIN_HASH=${formattedHash}`);
  console.log('');
}

main().catch(() => {
  console.error('[auth:hash-pin] Failed to generate PIN hash.');
  process.exitCode = 1;
});
