Pod::Spec.new do |s|
  s.name           = 'TypingDock'
  s.version        = '1.0.0'
  s.summary        = 'Local module: a view that moves with the keyboard, on its own duration and curve.'
  s.description    = 'Local module of the app: in a conversation, the writing bar and the messages move with the keyboard as one block, driven by the system. Nothing is read, recorded or sent.'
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
