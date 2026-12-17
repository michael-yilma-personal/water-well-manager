-- Checks made of several steps by several users (task D-1). Requires
-- lib/helpers.sql; the caller owns the transaction.
--
-- t.ok / t.rows / t.throws run ONE statement as one user and undo it. Here a
-- check is a short story: a platform administrator gives a grant, a member is
-- demoted, the member tries something. Each step runs as its own actor (null:
-- the connecting role), in order, and all of it is undone afterwards, so
-- checks still never depend on each other.

-- A statement that fails unless `q` (run as the step's actor) is true.
create function t.must(q text) returns text language sql immutable as $$
  select format('do $d$ begin if not coalesce((%s), false) then raise exception ''not true for this user''; end if; end $d$', q) $$;

-- Runs stmts[i] as actors[i], in order, then `chk` as the connecting role, and
-- undoes all of it. Passes when every step ran and chk returned true. With
-- `tolerate`, the LAST step may instead be refused with one of those SQLSTATEs
-- (it is then undone alone, and chk must hold all the same).
create function t.seq(name text, actors text[], stmts text[], chk text, tolerate text[] default '{}') returns text
language plpgsql
as $f$
declare
  n int := coalesce(array_length(stmts, 1), 0);
  step int := 0;
  v text;
  state text;
  msg text;
begin
  begin
    for i in 1 .. n loop
      step := i;
      if i = n and tolerate <> '{}' then
        begin
          perform t._become(actors[i]);
          execute stmts[i];
        exception when others then
          if not (sqlstate = any (tolerate)) then raise; end if;
        end;
      else
        perform t._become(actors[i]);
        execute stmts[i];
      end if;
      perform set_config('role', 'none', true);
      perform set_config('request.jwt.claims', '', true);
    end loop;
    step := n + 1;
    execute chk into v;
    raise exception using errcode = 'TR001', message = coalesce(v, '<null>');
  exception
    when sqlstate 'TR001' then
      get stacked diagnostics v = message_text;
    when others then
      state := sqlstate;
      msg := sqlerrm;
  end;
  return t._line(name, state is null and v in ('true', 't'),
    case when state is null then v
         when step > n then 'the check itself failed: ' || state || ': ' || msg
         else format('step %s of %s (as %s): error %s: %s', step, n, coalesce(actors[step], 'the connecting role'), state, msg) end);
end
$f$;

-- Runs the steps like t.seq; every step but the last must run, and the last
-- must raise one of `states`. All of it is undone.
create function t.seq_throws(name text, actors text[], stmts text[], variadic states text[]) returns text
language plpgsql
as $f$
declare
  n int := coalesce(array_length(stmts, 1), 0);
  step int := 0;
  state text;
  msg text;
begin
  begin
    for i in 1 .. n loop
      step := i;
      perform t._become(actors[i]);
      execute stmts[i];
      perform set_config('role', 'none', true);
      perform set_config('request.jwt.claims', '', true);
    end loop;
    raise exception using errcode = 'TR001';
  exception
    when sqlstate 'TR001' then
      state := '00000';
    when others then
      state := sqlstate;
      msg := sqlerrm;
  end;
  return t._line(name, n > 0 and step = n and state = any (states),
    case when state = '00000' then 'expected error ' || array_to_string(states, ' or ') || ', but the last step succeeded'
         when step < n then format('not checked, step %s of %s (as %s) failed: %s: %s', step, n, coalesce(actors[step], 'the connecting role'), state, msg)
         else 'expected error ' || array_to_string(states, ' or ') || ', got ' || state || ': ' || msg end);
end
$f$;
