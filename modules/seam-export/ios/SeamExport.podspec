Pod::Spec.new do |s|
  s.name             = 'SeamExport'
  s.version          = '1.0.0'
  s.summary          = 'Cuts, frames and captions Seam videos on the phone'
  s.description      = 'Carries out a render plan from src/domain/exportPlan.ts with AVFoundation.'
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
