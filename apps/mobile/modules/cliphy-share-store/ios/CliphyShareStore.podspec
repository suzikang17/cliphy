Pod::Spec.new do |s|
  s.name           = 'CliphyShareStore'
  s.version        = '1.0.0'
  s.summary        = 'Hands the share sheet its key and collects what it queued'
  s.description    = s.summary
  s.author         = 'Cliphy'
  s.homepage       = 'https://cliphy.app'
  s.license        = { :type => 'UNLICENSED' }
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,swift}"
end
