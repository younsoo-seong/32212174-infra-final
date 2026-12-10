locals {
  nodes = {
    lb01 = {
      tier             = "edge"
      service_offering = var.small_offering_name
      description      = "Edge Nginx TLS & Load Balancer (4 vCPU / 8 GiB)"
    }
    web01 = {
      tier             = "web"
      service_offering = var.small_offering_name
      description      = "Stateless ClearLedger App Node 1 (4 vCPU / 8 GiB)"
    }
    web02 = {
      tier             = "web"
      service_offering = var.small_offering_name
      description      = "Stateless ClearLedger App Node 2 (4 vCPU / 8 GiB)"
    }
    data01 = {
      tier             = "data"
      service_offering = var.medium_offering_name
      description      = "Internal Data & Observability Node (8 vCPU / 16 GiB)"
    }
  }
}

resource "cloudstack_instance" "nodes" {
  for_each = local.nodes

  name             = "${var.project_tag}-${var.environment}-${each.key}"
  display_name     = "${var.project_tag}-${var.environment}-${each.key}"
  service_offering = each.value.service_offering
  template         = var.template_id
  zone             = var.zone_id
  network_id       = var.network_id
  expunge          = true

  user_data = base64encode(templatefile("${path.module}/templates/cloud-init.sh.tftpl", {
    node_name      = "${var.project_tag}-${var.environment}-${each.key}"
    tier           = each.value.tier
    network_cidr   = var.network_cidr
    admin_cidr     = var.admin_cidr
    ssh_public_key = var.ssh_public_key
  }))

  tags = merge(var.common_tags, {
    Name = "${var.project_tag}-${var.environment}-${each.key}"
    Tier = each.value.tier
  })
}
