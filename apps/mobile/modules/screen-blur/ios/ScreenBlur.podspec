Pod::Spec.new do |s|
  s.name           = 'ScreenBlur'
  s.version        = '1.0.0'
  s.summary        = 'Local module: blurs everything behind a full-screen view, progressively.'
  s.description    = 'Local module of the app: behind the menu of a message, the whole screen blurs and comes back into focus. Drawn by the system (UIVisualEffectView). Nothing is read, recorded or sent.'
  s.author         = 'App'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,swift}"
end
