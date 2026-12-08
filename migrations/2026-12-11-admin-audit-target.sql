-- Permite registrar ações de moderação sobre pedidos de exclusão na auditoria.
alter table admin_audit_log drop constraint if exists admin_audit_log_target_type_check;
alter table admin_audit_log
  add constraint admin_audit_log_target_type_check
  check (target_type in ('user', 'group', 'delete_request'));
