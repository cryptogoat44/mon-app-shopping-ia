Pod::Spec.new do |s|
  s.name           = 'PieceOutline'
  s.version        = '1.0.0'
  s.summary        = 'Local module: outline of the item circled on a picture, computed on the device.'
  s.description    = 'Local module of the app: reads the picture already shown on the screen, finds the outline of the item inside the circled area and returns small transparent images of light around it. Everything runs on the device: no network, no file written, nothing kept.'
  s.author         = 'App'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.frameworks     = 'CoreGraphics', 'ImageIO', 'Vision'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,swift}"
end
