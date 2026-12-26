Pod::Spec.new do |s|
  s.name             = 'SeamCapture'
  s.version          = '1.0.0'
  s.summary          = 'Frame rate, exposure and heat for the Seam recorder'
  s.description      = 'Sets frame rate and exposure on the camera that expo-camera has open, and reports heat.'
  s.license          = 'MIT'
  s.author           = 'Seam'
  s.homepage         = 'https://github.com/swuits/seam-tennis'
  s.platforms        = { :ios => '16.4' }
  s.swift_version    = '5.9'
  s.source           = { git: 'https://github.com/swuits/seam-tennis.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
