import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

describe('production deployment workflow gate', () => {
  it('deploys successful main CI by default while preserving an explicit emergency kill switch', async () => {
    const workflow = await readFile(
      join(process.cwd(), '.github/workflows/deploy.yml'),
      'utf8',
    );

    expect(workflow).toContain("vars.ENABLE_PRODUCTION_DEPLOY != 'false'");
    expect(workflow).not.toContain("vars.ENABLE_PRODUCTION_DEPLOY == 'true'");
    expect(workflow).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(workflow).toContain("github.event_name == 'workflow_dispatch'");
  });

  it('uses non-secret deployment routing defaults while keeping SSH trust material secret', async () => {
    const workflow = await readFile(
      join(process.cwd(), '.github/workflows/deploy.yml'),
      'utf8',
    );

    expect(workflow).toContain("DEPLOY_HOST: ${{ vars.DEPLOY_HOST || secrets.DEPLOY_HOST || '163.245.212.15' }}");
    expect(workflow).toContain("DEPLOY_USER: ${{ vars.DEPLOY_USER || secrets.DEPLOY_USER || 'iassetsdeploy' }}");
    expect(workflow).toContain("DEPLOY_PORT: ${{ vars.DEPLOY_PORT || secrets.DEPLOY_PORT || '22' }}");
    expect(workflow).toContain("DEPLOY_INBOX: ${{ vars.DEPLOY_INBOX || secrets.DEPLOY_INBOX || '/home/iassetsdeploy/incoming' }}");
    expect(workflow).toContain('Missing deployment secret');
    expect(workflow).toContain('DEPLOY_SSH_KEY: ${{ secrets.DEPLOY_SSH_KEY }}');
    expect(workflow).toContain('DEPLOY_KNOWN_HOSTS: ${{ secrets.DEPLOY_KNOWN_HOSTS }}');
  });

  it('pins the Node 24 GitHub Actions releases immutably in the production deploy path', async () => {
    const workflow = await readFile(
      join(process.cwd(), '.github/workflows/deploy.yml'),
      'utf8',
    );

    // actions/checkout v7.0.1 and actions/download-artifact v8.0.1, pinned by commit SHA.
    expect(workflow).toContain(
      'uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    );
    expect(workflow).toContain(
      'uses: actions/download-artifact@3e5f45b2cfb9172054b4087a40e8e0b5a5461e7c',
    );
    expect(workflow).not.toMatch(/uses:\s+actions\/checkout@v\d/);
    expect(workflow).not.toMatch(/uses:\s+actions\/download-artifact@v\d/);
  });

  it('keeps artifact provenance, integrity and pinned SSH trust as hard deployment safeguards', async () => {
    const workflow = await readFile(
      join(process.cwd(), '.github/workflows/deploy.yml'),
      'utf8',
    );

    expect(workflow).toContain('Validate exact successful CI run provenance');
    expect(workflow).toContain('Download tested production artifact from CI');
    expect(workflow).toContain('Verify release artifact integrity');
    expect(workflow).toContain('DEPLOY_KNOWN_HOSTS');
    expect(workflow).toContain('KNOWN_HOST_QUERY="$DEPLOY_HOST"');
    expect(workflow).toContain('KNOWN_HOST_QUERY="[$DEPLOY_HOST]:$DEPLOY_PORT"');
    expect(workflow).toContain('ssh-keygen -F "$KNOWN_HOST_QUERY" -f ~/.ssh/known_hosts');
    expect(workflow).toContain('StrictHostKeyChecking=yes');
    expect(workflow).toContain('UserKnownHostsFile="$HOME/.ssh/known_hosts"');
    expect(workflow).toContain("sudo /usr/local/sbin/iassetspro-deploy-artifact '$RELEASE_SHA'");
  });

  it('flattens symlinks and hardlinks before publishing the production release archive', async () => {
    const workflow = await readFile(
      join(process.cwd(), '.github/workflows/ci.yml'),
      'utf8',
    );

    expect(workflow).toContain('tar --mode=go-w --dereference --hard-dereference');
    expect(workflow).toContain('-C .release-bundle -czf "$ARTIFACT" .');
    for (const entry of ['seed-data.sql', 'dev.pid', 'vps-screenshots', 'prisma/seed-demo-users-only.ts', 'prisma/seed-rotary-printer.ts']) {
      expect(workflow).toContain("--exclude='./" + entry + "'");
    }
    expect(workflow).toContain('"$GITHUB_SHA" --customer-clean');
    expect(workflow).toContain('release artifact contains link entry');
    expect(workflow).toContain('substr($1,1,1) == "l" || substr($1,1,1) == "h"');
  });

  it('ships the repository-owned PM cron runner and installer in the immutable production artifact', async () => {
    const workflow = await readFile(
      join(process.cwd(), '.github/workflows/ci.yml'),
      'utf8',
    );

    expect(workflow).toContain('scripts/iassetspro-pm-cron.sh');
    expect(workflow).toContain('scripts/install-iassetspro-pm-cron.sh');
    expect(workflow).toContain('test -x .release-bundle/scripts/iassetspro-pm-cron.sh');
    expect(workflow).toContain('test -x .release-bundle/scripts/install-iassetspro-pm-cron.sh');
  });
});
