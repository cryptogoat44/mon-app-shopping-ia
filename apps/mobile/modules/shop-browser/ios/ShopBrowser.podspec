Pod::Spec.new do |s|
  s.name           = 'ShopBrowser'
  s.version        = '1.0.0'
  s.summary        = 'Local module: opens a shop page in the Safari screen of iOS and says where the shop sent it.'
  s.description    = 'Local module of the app: presents SFSafariViewController exactly like expo-web-browser does, and returns the address given by Apple when the shop redirects the first page (safariViewController(_:initialLoadDidRedirectTo:)). It reads nothing else: not the page, not the browsing that follows. No network of its own, nothing kept.'
  s.author         = 'App'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.frameworks     = 'SafariServices'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,swift}"
end
