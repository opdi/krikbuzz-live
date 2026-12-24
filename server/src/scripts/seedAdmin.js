import 'dotenv/config';
import { prisma } from '../lib/prisma.js';
import { hashPassword } from '../lib/passwords.js';

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
const name = process.env.ADMIN_NAME?.trim() || 'Admin';

if (!email || !password) {
  console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD in server/.env before running npm run seed:admin.');
  process.exit(1);
}

if (password.length < 8 || password.length > 72) {
  console.error('ADMIN_PASSWORD must be 8 to 72 characters.');
  process.exit(1);
}

try {
  const passwordHash = await hashPassword(password);
  await prisma.user.upsert({
    where: { email },
    update: { passwordHash, name, role: 'admin' },
    create: { email, passwordHash, name, role: 'admin' },
  });
  console.log(`Admin account ready for ${email}`);
} catch {
  console.error('Admin seed failed. Check DATABASE_URL and that the database is reachable.');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
