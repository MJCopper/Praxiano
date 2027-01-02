# Steinberg ASIO SDK, used under GPLv3. Never install a driver on the user's PC.
if(DEFINED ENV{ASIO_SDK_DIR})
  set(asio_source "$ENV{ASIO_SDK_DIR}")
else()
  include(FetchContent)
  FetchContent_Declare(asiosdk
    URL https://download.steinberg.net/sdk_downloads/ASIO-SDK_2.3.5_2026-12-10.zip
    URL_HASH SHA256=ef5c3d2d6ce0ee83adfd90dad9fc1c77a7e0e82e46218312ff610919503d8da6)
  FetchContent_MakeAvailable(asiosdk)
  set(asio_source "${asiosdk_SOURCE_DIR}")
endif()
set(asio_include "${CMAKE_CURRENT_BINARY_DIR}/asio-juce7")
file(MAKE_DIRECTORY "${asio_include}")
foreach(header asiosys.h iasiodrv.h)
  configure_file("${asio_source}/common/${header}" "${asio_include}/${header}" COPYONLY)
endforeach()
# JUCE 7 uses long* for ASIOInt32*. Windows long is always 32 bits.
file(READ "${asio_source}/common/asio.h" asio_header)
string(REPLACE "typedef int32_t ASIOInt32;" "typedef long ASIOInt32;" asio_header "${asio_header}")
string(REPLACE "typedef uint32_t ASIOUInt32;" "typedef unsigned long ASIOUInt32;" asio_header "${asio_header}")
file(WRITE "${asio_include}/asio.h" "// Modified for JUCE 7 on Windows by Praxiano.\n${asio_header}")
