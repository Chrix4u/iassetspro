import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const login = readFileSync(join(process.cwd(), 'src/components/LoginPage.tsx'), 'utf8');

describe('production login presentation contract', () => {
  it('keeps the demo username selector without publishing passwords', () => {
    expect(login).toContain('Demo Accounts');
    expect(login).toContain('Select an account, then enter the password provided by your administrator.');
    expect(login).toContain("user: 'admin'");
    expect(login).not.toContain("admin123");
    expect(login).not.toContain("password123");
    expect(login).not.toContain("d.pass");
    expect(login).toContain("setUsername(d.user); setPassword('');");
    expect(login).toContain('showDemo');
  });

  it('does not restore unrelated unsupported presentation claims', () => {
    for (const forbidden of [
      '99.9%',
      '24/7',
      '27001 Certified',
      'iAssetsPro-WO-Workflow-Presentation.pptx',
      'enterprise-grade encryption',
    ]) {
      expect(login).not.toContain(forbidden);
    }
  });

  it('keeps the normal secure login flow', () => {
    expect(login).toContain('Welcome Back');
    expect(login).toContain('Secure role-based access');
    expect(login).toContain('Forgot password?');
  });
});
