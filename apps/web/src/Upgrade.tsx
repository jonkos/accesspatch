import { useEffect, useState, type FormEvent } from 'react';
import type { Project } from './types';

type PaidPlan = 'pro' | 'agency';

interface UpgradePanelProps {
  plan: PaidPlan;
  projects: Project[];
  loading: boolean;
  onCancel: () => void;
  onUpgradeProject: (project: Project) => void;
  onCreateAndUpgrade: (name: string) => void;
}

const PLAN_PRICE: Record<PaidPlan, string> = { pro: '$49', agency: '$199' };

export default function UpgradePanel({
  plan,
  projects,
  loading,
  onCancel,
  onUpgradeProject,
  onCreateAndUpgrade,
}: UpgradePanelProps) {
  const [selectedId, setSelectedId] = useState(projects[0]?.id ?? '__new__');
  const [projectName, setProjectName] = useState('My site');
  const [userSelected, setUserSelected] = useState(false);

  useEffect(() => {
    if (!userSelected && selectedId === '__new__' && projects.length > 0) {
      setSelectedId(projects[0].id);
    }
  }, [projects, selectedId, userSelected]);

  const creatingNew = projects.length === 0 || selectedId === '__new__';
  const planLabel = plan === 'pro' ? 'Pro' : 'Agency';

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    if (creatingNew) {
      const name = projectName.trim();
      if (!name) return;
      onCreateAndUpgrade(name);
      return;
    }
    const project = projects.find((item) => item.id === selectedId);
    if (project) onUpgradeProject(project);
  }

  return (
    <>
      <header className="page-head">
        <p className="kicker">Upgrade</p>
        <h1>Upgrade to {planLabel}</h1>
        <p className="lead">
          Paid plans are per project. Choose a project to upgrade or create a new one, then
          continue to the secure Creem checkout.
        </p>
      </header>

      <section className="panel">
        <form className="stack" onSubmit={handleSubmit}>
          {projects.length > 0 && (
            <>
              <label htmlFor="upgrade-project">Project</label>
              <select
                id="upgrade-project"
                value={selectedId}
                onChange={(event) => {
                  setUserSelected(true);
                  setSelectedId(event.target.value);
                }}
              >
                {projects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
                <option value="__new__">Create a new project</option>
              </select>
            </>
          )}

          {creatingNew && (
            <>
              <label htmlFor="upgrade-project-name">Project name</label>
              <input
                id="upgrade-project-name"
                value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
                placeholder="My site"
                required
              />
            </>
          )}

          <p className="muted small">
            You will be redirected to Creem to pay {PLAN_PRICE[plan]}/month. The project
            switches to {planLabel} as soon as Creem confirms the payment.
          </p>

          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading
                ? 'Opening checkout…'
                : `Continue to checkout — ${PLAN_PRICE[plan]}/mo`}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </form>
      </section>
    </>
  );
}
