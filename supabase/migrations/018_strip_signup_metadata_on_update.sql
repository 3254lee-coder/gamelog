begin;

-- Auth can refresh user metadata while creating the email identity after the
-- initial INSERT. Strip the admission before either write reaches Auth storage.
drop trigger lt_strip_signup_admission on auth.users;
create trigger lt_strip_signup_admission
before insert or update of raw_user_meta_data on auth.users
for each row execute function lt_signup.strip_admission();

commit;
