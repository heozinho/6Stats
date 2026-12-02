import dotenv from 'dotenv';

dotenv.config({ path: '.dev.vars' });
dotenv.config();

export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing ${name}. Set it in the environment or .dev.vars. Do not commit secrets.`);
  }
  return value;
}
