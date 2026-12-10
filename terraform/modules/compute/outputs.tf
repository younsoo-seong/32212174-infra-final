output "lb01_id" {
  description = "CloudStack instance ID of lb01"
  value       = cloudstack_instance.nodes["lb01"].id
}

output "data01_id" {
  description = "CloudStack instance ID of data01"
  value       = cloudstack_instance.nodes["data01"].id
}

output "lb01_ip" {
  description = "Assigned IP address of lb01"
  value       = cloudstack_instance.nodes["lb01"].ip_address
}

output "web01_ip" {
  description = "Assigned IP address of web01"
  value       = cloudstack_instance.nodes["web01"].ip_address
}

output "web02_ip" {
  description = "Assigned IP address of web02"
  value       = cloudstack_instance.nodes["web02"].ip_address
}

output "data01_ip" {
  description = "Assigned IP address of data01"
  value       = cloudstack_instance.nodes["data01"].ip_address
}
