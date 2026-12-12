# Onexpower - G1 Edition
Cinnamon Applet | Onexplayer G1 Power &amp; Performance Controls for the Cinnamon Desktop Environment



## Documentation (Included in the applet Instructions.txt file.)

Onexpower - G1 Edition

Onexplayer G1 Power & Performance Controls for the Cinnamon Desktop Environment



This applet was made for the Onexplayer G1 - Ryzen 7 8840U model. It is untested on other models/hardware.

I used Linux Mint Debian Edition 7. Other distros/software configurations are untested.

Also, using other software like Handheld Hardware Daemon (HHD) may cause clashes with this applet.






### Installation Instructions - Part 1 - Required ACPI_CALL DKMS MODULE:

Make sure the ACPI_Call DKMS module is installed and loaded, or this applet will not work.

The below instructions are for Linux Mint Debian Edition 7.

### Install acpi_call (If you haven't already.)
```sudo apt install acpi-call-dkms```

### Load acpi_call (If you haven't already.)
```sudo modprobe acpi_call```
```echo "acpi_call" | sudo tee /etc/modules```



### Installation Instructions - Part 2 - Recommended CPU DRIVER OPMODE:

Setting your APU's CPU DRIVER OPMODE to "Guided" is recommended, to enable more fine control options. 
You can use tools like TLP or TLP-GUI to do this. 

Note: CPU Frequency sliders may not work if you're not on a 6.13/6.14 kernel (or newer) with the proper bug fixes. 

In TLP-GUI:

- Under General, check the TLP_ENABLE checkbox.

- Under Graphics, Only check AMDGPU ABM LEVEL. Set AMDGPU_ABMLEVEL_ON_AC to 1, Set AMDGPU_ABMLEVEL_ON_BAT to 4.

- Under Processor, only check CPU_DRIVER_OPMODE_ON_AC and CPU_DRIVER_OPMODE_ON_BATT. Set both modes to "guided". You may also check NMI_WATCHDOG and turn off the switch; other than that, leave the other options unchecked.



### Installation Instructions - Part 3 - Required SUDOER Permissions:

This applet requires SUDOER permissions so that the changes can be made upon your request without prompting for a password every time, much like how Handheld Hardware Daemon works.

The applet will display a prompt with a button to fix the permissions issue; if permissions haven't been granted (or if they've been removed). 

After permissions have been granted, you can make settings adjustments without typing your password every time, much like in handheld hardware daemon.






### Upon loading, the applet applies some optimized, balanced defaults:

- TDP Average: 15 Watts (It's enough for most normal tasks, while saving battery.)

- iGPU Performance Mode: auto (Allows the iGPU to throttle up and down as needed, giving balanced performance.)

- CPU Performance Mode: performance (Keeps things snappy.)

- Target Temp: 70C (To help protect your hardware, especially your battery from swelling due to overheating.)

Your settings aren't saved permanently, and the above defaults will be loaded upon reboot (or whenever the applet reloads).

I've personally ran mine docked, with a 30 watt limit, etc. and ended up having to replace the battery within about a year. So I would suggest not running full power all the time, as TBH 15 watts is enough for most tasks and most older games.

This is a rather niche device after all, and replacement parts like batteries may be expensive and hard to come by (especially in the future - if that even remains possible). Take care of your device and it will last you longer. :)




### Clean Uninstallation Instructions:

#### Remove the applet (This removes the applet. You can also do this from the Applets GUI menu.)
```rm -rf ~/.local/share/cinnamon/applets/Onexpower-G1_Edition@RFMG```

#### Remove the sudoers rule (This command removes the permissions that was password prompted for on the very first run.)
```sudo rm -f /etc/sudoers.d/onexpower```

#### Remove acpi_call from auto-load (If you added it for this applet - be sure other software doesn't need it before unloading!)
```sudo sed -i '/acpi_call/d' /etc/modules```

#### Remove acpi_call from auto-load (Another option, same as above - be sure other software doesn't need it before unloading!)
```sudo rmmod acpi_call```

#### Remove acpi_call pakage entirely (Be sure other software doesn't need it before uninstalling!)
```sudo apt remove acpi-call-dkms```

#### Restart Cinnamon to clear the applet without rebooting - (Or you can reboot.)
```cinnamon --replace```






Made with <3 by RFMG/Fanboy Studios with the help of AI (https://ask.brave.com).

This applet is provided as is without any warranty. Use it at your own risk; as you only are liable for your actions!
