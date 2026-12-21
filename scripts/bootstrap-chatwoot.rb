# Idempotent Chatwoot bootstrap, run inside the chatwoot container by scripts/bootstrap-chatwoot.sh.
# Creates the account + an administrator (also a SuperAdmin) and prints the user's API access token.
# Replaces the manual first-run onboarding screen.
name     = ENV.fetch('BOOT_ACCOUNT_NAME', 'MaalDost')
email    = ENV.fetch('BOOT_ADMIN_EMAIL')
password = ENV.fetch('BOOT_ADMIN_PASSWORD')

user = User.find_by(email: email)
if user.nil?
  user = User.new(name: 'MaalDost Admin', email: email, password: password, password_confirmation: password)
  user.type = 'SuperAdmin'
  user.skip_confirmation!
  user.save!
end

account = user.accounts.first || Account.create!(name: name, locale: 'en')
AccountUser.find_or_create_by!(account: account, user: user) { |au| au.role = :administrator }

# finish the installation onboarding so the UI goes straight to login
::Redis::Alfred.delete(::Redis::Alfred::CHATWOOT_INSTALLATION_ONBOARDING)
# no public sign-ups
begin
  cfg = InstallationConfig.find_or_initialize_by(name: 'ENABLE_ACCOUNT_SIGNUP')
  cfg.value = 'false'
  cfg.save!
rescue StandardError => e
  warn "could not set ENABLE_ACCOUNT_SIGNUP: #{e.message}"
end

# the agent-bot webhook (n8n) gets 30 s instead of Chatwoot's default 5 s: on a timeout Chatwoot opens the
# conversation for humans and the bot goes silent, which happened when n8n was busy or had just restarted
begin
  cfg = InstallationConfig.find_or_initialize_by(name: 'WEBHOOK_TIMEOUT')
  cfg.value = 30
  cfg.save!
  GlobalConfig.clear_cache if GlobalConfig.respond_to?(:clear_cache)
rescue StandardError => e
  warn "could not set WEBHOOK_TIMEOUT: #{e.message}"
end

token = user.access_token || user.create_access_token
puts "CHATWOOT_ACCOUNT_ID=#{account.id}"
puts "CHATWOOT_API_TOKEN=#{token.token}"
