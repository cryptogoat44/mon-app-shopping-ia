Pod::Spec.new do |s|
  s.name           = 'MirrorPicture'
  s.version        = '1.0.0'
  s.summary        = 'Local module: one still picture of the live try-on, taken when the member asks for it.'
  s.description    = 'Local module of the app: takes one frame of the live try-on already shown on the screen, writes the mention "AI-modified image" on it and returns it as a JPEG in memory. Also copies the generated try-on video with the same kind of mention, next to the original in the app cache, when the member saves or shares it. Everything runs on the device: no network, no sound recorded.'
  s.author         = 'App'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.frameworks     = 'AVFoundation', 'CoreGraphics', 'CoreImage', 'CoreText', 'ImageIO'

  s.dependency 'ExpoModulesCore'
  # LiveKit (@livekit/react-native): its setup is called at the first live try-on, instead of when the app starts.
  s.dependency 'livekit-react-native'
  # The module that shows the live try-on (@livekit/react-native-webrtc): its streams are read, nothing else.
  s.dependency 'livekit-react-native-webrtc'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,swift}"
end
