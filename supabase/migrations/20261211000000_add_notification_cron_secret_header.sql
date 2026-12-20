do $migration$
declare
  notification_job record;
  updated_command text;
  -- Stop at the next named argument or the end of the call, skipping quoted strings.
  headers_argument constant text := $pattern$(\mheaders\s*(?::=|=>)\s*)((?:'(?:[^']|'')*'|"(?:[^"]|"")*"|(?!,\s*\w+\s*(?::=|=>)|\)\s*;?\s*$)[^'"])+)$pattern$;
  vault_header constant text := $header$jsonb_build_object('x-cron-secret', (
    select decrypted_secret
    from vault.decrypted_secrets
    where name in ('cron_secret', 'CRON_SECRET')
    order by (name = 'cron_secret') desc
    limit 1
  ))$header$;
begin
  for notification_job in
    select jobid, jobname, command
    from cron.job
    where jobname in ('notify-registration-open', 'notify-activity-reminder')
  loop
    if strpos(notification_job.command, vault_header) > 0 then
      continue;
    end if;

    -- Append to the existing headers without copying credentials into the migration.
    updated_command := regexp_replace(
      notification_job.command,
      headers_argument,
      $replacement$\1coalesce((\2), '{}'::jsonb) || $replacement$ || vault_header,
      'i'
    );

    if updated_command = notification_job.command then
      raise exception 'Unexpected HTTP headers in notification cron job %', notification_job.jobname;
    end if;

    perform cron.alter_job(job_id := notification_job.jobid, command := updated_command);
  end loop;
end;
$migration$;
