export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-sidebar-primary text-sm font-bold tracking-tight text-sidebar-primary-foreground">
        AL
      </div>
      <div className="leading-tight">
        <div className="text-sm font-semibold text-sidebar-accent-foreground">AL Assessorias</div>
        <div className="text-xs text-sidebar-foreground/70">Departamento Pessoal</div>
      </div>
    </div>
  );
}
